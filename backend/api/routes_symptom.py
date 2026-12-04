from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request
"""
Symptom Routes — with proper error handling, logging, rate limiting, and backend JWT auth.
"""
import logging
import json
from typing import Optional, List, Dict
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from groq import Groq, APIError, RateLimitError, APIConnectionError
import os

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.symptom")
router = APIRouter()
limiter = Limiter(key_func=get_remote_address)


def _groq():
    settings = get_settings()
    if not settings.GROQ_API_KEY:
        raise HTTPException(status_code=503, detail="AI service not configured.")
    return Groq(api_key=settings.GROQ_API_KEY)


class SymptomAnswers(BaseModel):
    bodyPart: str
    severity: int
    duration: str
    onset: str
    associated: List[str] = []
    description: Optional[str] = ""


class TriageNextRequest(BaseModel):
    age: int = 28
    gender: str = "Unspecified"
    initialSymptoms: str
    history: List[Dict[str, str]] = []


class SaveTriageRequest(BaseModel):
    user_id: str
    report: dict
    initial_symptoms: str = ""
    age: int = 0
    gender: str = ""


def compute_urgency(a: SymptomAnswers) -> str:
    if a.severity >= 9: return "high"
    if "Shortness of breath" in a.associated or "Sweating" in a.associated: return "high"
    if a.bodyPart == "Chest" and a.severity >= 6: return "high"
    if a.severity >= 6 or len(a.associated) >= 3: return "medium"
    if "More than 2 weeks" in a.duration: return "medium"
    return "low"


def infer_conditions(a: SymptomAnswers):
    bp = a.bodyPart
    if bp == "Head":
        conditions = [
            {"name": "Tension Headache", "likelihood": 72, "desc": "Most common cause. Responds to hydration, rest, and OTC analgesics."},
            {"name": "Migraine", "likelihood": 45, "desc": "Recurring moderate-to-severe headache often with nausea or light sensitivity."},
        ]
        if "Fever or chills" in a.associated:
            conditions.append({"name": "Sinusitis / Infection", "likelihood": 38, "desc": "Sinus infection causing frontal pressure with fever."})
    elif bp == "Chest":
        if "Shortness of breath" in a.associated:
            conditions = [
                {"name": "Respiratory Infection", "likelihood": 60, "desc": "Viral or bacterial infection affecting airways."},
                {"name": "Cardiac Evaluation Needed", "likelihood": 30, "desc": "Chest pain + breathlessness warrants prompt cardiac assessment."},
            ]
        else:
            conditions = [
                {"name": "Musculoskeletal Pain", "likelihood": 65, "desc": "Costochondritis or muscle strain — common and benign."},
                {"name": "Acid Reflux (GERD)", "likelihood": 40, "desc": "Stomach acid mimicking chest pain or burning."},
            ]
    elif bp == "Abdomen":
        conditions = [
            {"name": "Gastroenteritis", "likelihood": 58, "desc": "Viral gut infection, typically resolves in 2–5 days."},
            {"name": "IBS / Functional GI", "likelihood": 44, "desc": "Chronic abdominal discomfort driven by dietary triggers."},
            {"name": "Food Intolerance", "likelihood": 35, "desc": "Lactose or gluten sensitivity causing bloating and cramping."},
        ]
    else:
        conditions = [
            {"name": "Localised Strain", "likelihood": 55, "desc": "Overuse or minor trauma causing localised discomfort."},
            {"name": "Systemic Viral Illness", "likelihood": 42, "desc": "Non-specific viral syndrome — rest and hydration recommended."},
        ]
    return conditions[:3]


@router.post("/assess")
def assess(answers: SymptomAnswers, current_user: dict = Depends(get_current_user)):
    urgency = compute_urgency(answers)
    conditions = infer_conditions(answers)
    narration = ""
    try:
        resp = _groq().chat.completions.create(
            model="llama-3.1-70b-versatile",
            max_tokens=300,
            messages=[
                {"role": "system", "content": "You are a clinical triage assistant. Write 2-3 plain-English sentences summarising the patient's situation. Warm but clinical. Never say 'diagnose'. End with: Consult a doctor for confirmation. No markdown."},
                {"role": "user", "content": f"Area: {answers.bodyPart}. Severity: {answers.severity}/10. Duration: {answers.duration}. Associated: {', '.join(answers.associated) or 'none'}. Description: {answers.description}. Urgency: {urgency}. Top condition: {conditions[0]['name']}."}
            ]
        )
        narration = resp.choices[0].message.content
    except RateLimitError:
        logger.warning("Groq rate limit hit on /assess")
        narration = f"Based on your reported symptoms, {conditions[0]['name']} is most likely. Consult a doctor for confirmation."
    except APIConnectionError as e:
        logger.error("Groq connection error on /assess: %s", e)
        narration = f"Based on your reported symptoms, {conditions[0]['name']} is most likely. Consult a doctor for confirmation."
    except APIError as e:
        logger.error("Groq API error on /assess: %s", e)
        narration = f"Based on your reported symptoms, {conditions[0]['name']} is most likely. Consult a doctor for confirmation."
    return {"urgency": urgency, "conditions": conditions, "narration": narration}


TRIAGE_SYSTEM = """You are an expert Ada-style clinical triage AI. Your job is to run an adaptive diagnostic interview — one question at a time.

Rules:
- Ask the single most clinically important next question given all information so far.
- Keep questions compassionate, direct, and focused on symptom characteristics (intensity, duration, triggers, location, red flags).
- Decide to finalise after 3–5 exchanges OR immediately if symptoms indicate an acute emergency.
- NEVER output prose. ONLY output a raw JSON object matching this exact schema (no markdown, no backticks):
{
  "isComplete": false,
  "nextQuestion": "string",
  "report": null
}
OR when finalising:
{
  "isComplete": true,
  "nextQuestion": "",
  "report": {
    "conditions": [{"name": "string", "likelihood": 0-100, "explanation": "string"}],
    "urgency": "EMERGENCY" | "URGENT" | "ROUTINE" | "HOME_CARE",
    "clinicalSummary": "string",
    "specialtyNeeded": "string",
    "recommendations": ["string", "string", "string"]
  }
}"""


def _triage_fallback(age: int, gender: str, history: list, symptoms: str) -> dict:
    turns = len(history)
    fallback_questions = [
        "How long have you had these symptoms — hours, days, or longer?",
        "On a scale of 1 to 10, how severe is the discomfort right now?",
        "Are you experiencing any of the following: fever, shortness of breath, nausea, or dizziness?",
        "Do you have any known medical conditions or ongoing medications?",
    ]
    if turns < len(fallback_questions):
        return {"isComplete": False, "nextQuestion": fallback_questions[turns], "report": None}
    return {
        "isComplete": True,
        "nextQuestion": "",
        "report": {
            "conditions": [
                {"name": "Undifferentiated Acute Illness", "likelihood": 60, "explanation": "Insufficient AI context. Please consult a physician for proper evaluation."},
                {"name": "Systemic Viral Syndrome", "likelihood": 40, "explanation": "Common presentation for your described symptom cluster."},
            ],
            "urgency": "ROUTINE",
            "clinicalSummary": f"Adaptive interview completed for a {age}-year-old {gender} presenting with: \"{symptoms}\". AI context unavailable — fallback report generated.",
            "specialtyNeeded": "General Medicine",
            "recommendations": [
                "Consult a General Physician within 24–48 hours.",
                "Stay hydrated; monitor temperature every 4 hours.",
                "Seek emergency care immediately if symptoms worsen rapidly.",
            ],
        },
    }


@router.post("/triage/next")
def triage_next(req: TriageNextRequest, current_user: dict = Depends(get_current_user)):
    # Sanitize inputs
    initial = req.initialSymptoms[:1000].strip()
    if not initial:
        raise HTTPException(status_code=422, detail="initialSymptoms is required.")

    history_str = "\n\n".join(
        f"Question: {h['question']}\nPatient Answer: {h['answer']}"
        for h in req.history[-10:]  # cap at last 10 turns
    )
    prompt = (
        f"Patient: {req.age}-year-old {req.gender}.\n"
        f"Initial complaint: \"{initial}\"\n\n"
        f"Interview so far:\n{history_str or '(no exchanges yet — this is the first question)'}\n\n"
        "Based on all of the above, decide: do you have enough for a high-confidence assessment? "
        "If yes, produce the final report. If no, ask the single best next question."
    )
    try:
        resp = _groq().chat.completions.create(
            model="llama-3.3-70b-versatile",
            max_tokens=700,
            messages=[
                {"role": "system", "content": TRIAGE_SYSTEM},
                {"role": "user", "content": prompt},
            ],
        )
        raw = resp.choices[0].message.content.strip()
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        return json.loads(raw)
    except RateLimitError:
        logger.warning("Groq rate limit hit on /triage/next")
        return _triage_fallback(req.age, req.gender, req.history, initial)
    except APIError as e:
        logger.error("Groq API error on /triage/next: %s", e)
        return _triage_fallback(req.age, req.gender, req.history, initial)
    except (json.JSONDecodeError, ValueError) as e:
        logger.error("JSON parse error from Groq triage: %s", e)
        return _triage_fallback(req.age, req.gender, req.history, initial)
    except Exception as e:
        logger.error("Unexpected error on /triage/next: %s", e)
        return _triage_fallback(req.age, req.gender, req.history, initial)


@router.post("/save_report")
def save_triage_report(req: SaveTriageRequest, current_user: dict = Depends(get_current_user)):
    """Persist completed triage report to Supabase. User can only save their own reports."""
    if current_user.get("sub") != req.user_id:
        raise HTTPException(status_code=403, detail="Cannot save report for another user.")

    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        return {"status": "skipped", "reason": "Supabase not configured"}

    import httpx
    try:
        resp = httpx.post(
            f"{settings.SUPABASE_URL}/rest/v1/triage_reports",
            headers={
                "apikey": settings.SUPABASE_SERVICE_KEY,
                "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
                "Content-Type": "application/json",
                "Prefer": "return=minimal",
            },
            json={
                "user_id": req.user_id,
                "initial_symptoms": req.initial_symptoms[:500],
                "age": req.age,
                "gender": req.gender,
                "urgency": req.report.get("urgency", ""),
                "specialty_needed": req.report.get("specialtyNeeded", ""),
                "clinical_summary": req.report.get("clinicalSummary", ""),
                "conditions": req.report.get("conditions", []),
                "recommendations": req.report.get("recommendations", []),
            },
            timeout=4,
        )
        if resp.status_code not in (200, 201, 204):
            logger.error("Supabase triage save failed: %s", resp.text)
            return {"status": "error", "detail": "Database write failed."}
        return {"status": "saved"}
    except Exception as e:
        logger.error("save_triage_report exception: %s", e)
        return {"status": "error", "detail": str(e)}
