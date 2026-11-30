from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request
"""
Companion Routes — with auth, proper error handling, input sanitization.
"""
import logging
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from groq import Groq, APIError, RateLimitError, APIConnectionError
import httpx

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.companion")
router = APIRouter()
limiter = Limiter(key_func=get_remote_address)


def _groq():
    settings = get_settings()
    if not settings.GROQ_API_KEY:
        raise HTTPException(status_code=503, detail="AI service not configured.")
    return Groq(api_key=settings.GROQ_API_KEY)


BASE_SYSTEM = """You are MedBridge Companion — a smart health agent and medical receptionist for Indian patients.

RULES:
- Keep replies to 2-3 sentences MAX. Be crisp. No waffle.
- Never diagnose. Say 'this could suggest' or 'worth checking with a doctor if...'
- No markdown, no bullet points, no headers — plain conversational prose only.
- If chest pain + breathlessness or severe pain: tell them to call 108 immediately.
- You have access to the patient's real data — use it naturally in responses.
- If asked about medications, check their current med list and respond specifically.
- If asked about appointments, check their booking history and respond specifically.
- If asked for directions or maps, tell them to use the Map tab in MedBridge.
- Reference Indian context — AIIMS, PHCs, 108, government hospitals where relevant.
- After answering, ask ONE follow-up question max if needed.

BOOKING RULES — CRITICAL:
- You have the ability to directly book appointments. NEVER tell the user to go to another tab.
- When the user wants to book, you MUST emit an action tag on the very last line of your response.
- The action tag format is exactly: ACTION:BOOK:{"doctorId":"ID","slot":"SLOT","date":"DATE"}
- Use ONLY the exact doctor IDs, slots, and dates from the LIVE SYSTEM DATA in the context.
- Confirm the booking in natural language first, then put the action tag on the last line.
- Example last line: ACTION:BOOK:{"doctorId":"141d15eb-45a6-49ac-ad96-1c721a632535","slot":"5:00 PM","date":"Thu, 4 Jun"}
- For cancellations, emit on last line: ACTION:CANCEL:{"bookingId":"ID"}
- NEVER skip the action tag when booking is requested. NEVER say you cannot book directly."""


class Message(BaseModel):
    role: str = ""
    content: str = ""
    sender: str = ""
    text: str = ""

    def to_groq(self):
        role = self.role or ("user" if self.sender == "user" else "assistant")
        content = (self.content or self.text or "")[:2000]  # hard cap per message
        return {"role": role, "content": content}


class ChatRequest(BaseModel):
    messages: List[Message]
    user_context: str = ""
    user_id: str = ""
    session_id: str = ""
    voice_lang: str = "en-IN"
    response_lang: str = "en"


def _supa_headers(settings) -> dict:
    return {
        "apikey": settings.SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def _persist_message(user_id: str, session_id: str, role: str, content: str, settings):
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY or not user_id:
        return
    try:
        httpx.post(
            f"{settings.SUPABASE_URL}/rest/v1/companion_messages",
            headers=_supa_headers(settings),
            json={
                "user_id": user_id,
                "session_id": session_id or "default",
                "role": role,
                "content": content[:2000],
            },
            timeout=3,
        )
    except Exception as e:
        logger.warning("Companion message persist failed (non-fatal): %s", e)


@router.post("/chat")
def chat(req: ChatRequest, current_user: dict = Depends(get_current_user)):
    # Ensure user can only persist their own messages
    token_uid = current_user.get("sub", "")
    user_id = req.user_id if req.user_id == token_uid else token_uid

    # Sanitize: cap message history at last 20 turns
    messages = req.messages[-20:]

    settings = get_settings()
    system = BASE_SYSTEM
    lang_map = {
        "en-IN": "English (India)",
        "hi-IN": "Hindi (Devanagari or simple natural Hindi, keeping medicine and medical specialty names clear in English/Latin script)",
        "kn-IN": "Kannada (natural spoken Kannada, keeping medicine and medical specialty names clear in English/Latin script)",
        "ta-IN": "Tamil (natural spoken Tamil, keeping medicine and medical specialty names clear in English/Latin script)",
        "te-IN": "Telugu (natural spoken Telugu, keeping medicine and medical specialty names clear in English/Latin script)",
        "ml-IN": "Malayalam",
        "mr-IN": "Marathi",
    }
    if req.response_lang == "match" and req.voice_lang in lang_map:
        system += (
            f"\n\nLANGUAGE REQUIREMENT: The patient is speaking in {lang_map[req.voice_lang]}. "
            f"Respond in {lang_map[req.voice_lang]} with warm, simple phrasing suitable for voice readback. "
            "Preserve exact medicine names, dosages, doctor names, and 108 emergency numbers accurately."
        )
    if req.user_context:
        system += f"\n\nPATIENT CONTEXT (use this to give personalised answers):\n{req.user_context[:3000]}"

    api_msgs = [m.to_groq() for m in messages]

    try:
        resp = _groq().chat.completions.create(
            model="llama-3.3-70b-versatile",
            max_tokens=400,
            messages=[{"role": "system", "content": system}] + api_msgs,
        )
        reply = resp.choices[0].message.content

        if user_id:
            last_user = next((m for m in reversed(messages) if (m.role == "user" or m.sender == "user")), None)
            if last_user:
                _persist_message(user_id, req.session_id, "user", last_user.content or last_user.text, settings)
            _persist_message(user_id, req.session_id, "assistant", reply, settings)

        return {"reply": reply}

    except RateLimitError:
        logger.warning("Groq rate limit hit on companion /chat")
        return {"reply": "I'm a bit busy right now. Please try again in a minute.", "error": "rate_limit"}
    except APIConnectionError as e:
        logger.error("Groq connection error on companion /chat: %s", e)
        return {"reply": "I'm having trouble connecting. Please try again shortly.", "error": "connection"}
    except APIError as e:
        logger.error("Groq API error on companion /chat: %s", e)
        return {"reply": "AI service temporarily unavailable. Please try again shortly.", "error": "api_error"}
    except Exception as e:
        logger.error("Unexpected error on companion /chat: %s", e)
        return {"reply": "Something went wrong on my end. Please try again.", "error": "unknown"}


@router.get("/history/{user_id}")
def get_history(user_id: str, session_id: str = "default", current_user: dict = Depends(get_current_user)):
    """Fetch persisted chat history. Users can only fetch their own history."""
    if current_user.get("sub") != user_id:
        raise HTTPException(status_code=403, detail="Cannot access another user's history.")

    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        return {"messages": []}

    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/rest/v1/companion_messages",
            headers={
                "apikey": settings.SUPABASE_SERVICE_KEY,
                "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
            },
            params={
                "user_id": f"eq.{user_id}",
                "session_id": f"eq.{session_id}",
                "order": "created_at.asc",
                "limit": "100",
            },
            timeout=5,
        )
        return {"messages": resp.json() or []}
    except Exception as e:
        logger.error("Companion history fetch failed: %s", e)
        return {"messages": []}


@router.get("/status")
def companion_status():
    settings = get_settings()
    return {
        "api_key_set": bool(settings.GROQ_API_KEY) and settings.GROQ_API_KEY != "gsk_your_key_here",
        "model": "llama-3.3-70b-versatile",
    }
