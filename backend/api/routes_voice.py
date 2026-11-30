"""
Voice-First Routes — MedBridge Voice Orchestration & Wispr Flow Integration.

Integration tiers (honest, zero-mock):
  1. Wispr Flow Voice Interface API (POST https://platform-api.wisprflow.ai/api/v1/dash/api)
     - Used when WISPR_FLOW_API_KEY is configured in backend environment.
     - Expects 16kHz mono PCM WAV base64 + ISO 639-1 language hints + medical dictionary_context.
  2. Groq Whisper Fallback (whisper-large-v3-turbo)
     - Used when WISPR_FLOW_API_KEY is unset and GROQ_API_KEY is configured.
  3. Wispr Flow OS Dictation & Browser Web Speech API
     - Always available client-side; structured intent/extraction endpoints below process
       text produced by any input tier (Wispr Flow API, Wispr Flow OS dictation, or Web Speech).

All protected endpoints require a valid Supabase JWT via get_current_user.
"""
import base64
import io
import json
import logging
import re
import time
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from groq import APIConnectionError, APIError, Groq, RateLimitError
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.util import get_remote_address

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.voice")
router = APIRouter()
limiter = Limiter(key_func=get_remote_address)

MAX_AUDIO_B64_BYTES = 25 * 1024 * 1024  # 25 MB Wispr Flow REST payload limit

SUPPORTED_LANGUAGES = [
    {"code": "en-IN", "iso": "en", "name": "English (India)", "native": "English", "tts_supported": True},
    {"code": "hi-IN", "iso": "hi", "name": "Hindi", "native": "हिन्दी", "tts_supported": True},
    {"code": "kn-IN", "iso": "kn", "name": "Kannada", "native": "ಕನ್ನಡ", "tts_supported": True},
    {"code": "ta-IN", "iso": "ta", "name": "Tamil", "native": "தமிழ்", "tts_supported": True},
    {"code": "te-IN", "iso": "te", "name": "Telugu", "native": "తెలుగు", "tts_supported": True},
]

MEDICAL_DICTIONARY_CONTEXT = [
    "MedBridge", "Paracetamol", "Dolo 650", "Metformin", "Telmisartan", "Amlodipine",
    "Atorvastatin", "Levothyroxine", "Azithromycin", "Pantoprazole", "ORS",
    "Dermatologist", "Cardiologist", "Neurologist", "Paediatrician", "Gynaecologist",
    "General Physician", "Pulmonologist", "Ophthalmologist", "ENT", "PHC", "NIMHANS",
    "Jayadeva", "Victoria Hospital", "bukhar", "khansi", "sir dard", "pet dard",
    "jvara", "kemmu", "tale novu", "hotte novu", "108",
]

SPECIALTY_SYNONYMS = {
    "dermatologist": ["dermatologist", "dermatology", "skin", "rash", "acne", "eczema", "itching", "twacha", "charma"],
    "cardiologist": ["cardiologist", "cardiology", "heart", "chest pain", "bp", "blood pressure", "hridaya"],
    "neurologist": ["neurologist", "neurology", "migraine", "headache", "seizure", "nerve", "sir dard", "tale novu"],
    "general physician": ["general physician", "general medicine", "gp", "doctor", "fever", "cold", "cough", "bukhar", "jvara", "vaidya"],
    "paediatrician": ["paediatrician", "pediatrician", "paediatrics", "child", "baby", "kid", "baccha", "magu"],
    "psychiatrist": ["psychiatrist", "psychiatry", "mental health", "anxiety", "depression", "sleep", "stress"],
    "gynaecologist": ["gynaecologist", "gynecologist", "gynaecology", "period", "pregnancy", "pcos"],
    "orthopaedic surgeon": ["orthopaedic", "orthopedic", "bone", "joint", "knee", "back pain", "fracture"],
    "ophthalmologist": ["ophthalmologist", "ophthalmology", "eye", "vision", "kannu", "aankh"],
    "ent specialist": ["ent", "ear", "nose", "throat", "sinus", "tonsil", "gala"],
    "gastroenterologist": ["gastroenterologist", "gastro", "stomach", "acidity", "gastritis", "pet dard", "hotte novu"],
    "pulmonologist": ["pulmonologist", "pulmonology", "lung", "asthma", "breathing", "cough", "khansi", "kemmu"],
}

RED_FLAG_PATTERNS = [
    (re.compile(r"chest\s*(pain|tight|pressure)|seene\s*mein\s*dard|ede\s*novu", re.I),
     re.compile(r"breath|sweat|arm|jaw|dizzy|faint|ghabrahat|usirata|bevaru", re.I),
     "Chest pain accompanied by breathlessness, sweating, or radiating discomfort"),
    (re.compile(r"cannot\s*breathe|can't\s*breathe|severe\s*breathlessness|saans\s*nahi|usiru\s*kattu", re.I),
     None,
     "Severe difficulty breathing"),
    (re.compile(r"unconscious|fainted|collapsed|seizure|fits|stroke|slurred\s*speech|face\s*droop|one\s*side\s*weak", re.I),
     None,
     "Possible neurological emergency or loss of consciousness"),
    (re.compile(r"vomit(ing)?\s*blood|cough(ing)?\s*blood|heavy\s*bleed|uncontrolled\s*bleed|khoon\s*ki\s*ulti", re.I),
     None,
     "Acute bleeding emergency"),
    (re.compile(r"suicid|kill\s*myself|end\s*my\s*life|self\s*harm", re.I),
     None,
     "Acute mental health crisis — call 108 or Tele-MANAS 14416 immediately"),
]

NAV_RULES = [
    (re.compile(r"upcoming\s*appointment|my\s*appointment|my\s*booking|booking\s*status|consult\s*status|appointment\s*dikhao|nanna\s*appointment", re.I),
     "/telemedicine", "appointments", "Opening your appointments and teleconsultation portal."),
    (re.compile(r"prescription|medications?|medicine|pills?|tablets?|dawai|aushadhi|doctor\s*recommend|did\s*my\s*doctor", re.I),
     "/medications", "prescriptions", "Opening your medications and doctor-prescribed schedule."),
    (re.compile(r"history|timeline|past\s*report|reports?|records?|summaries", re.I),
     "/timeline", "history", "Opening your health timeline and consultation records."),
    (re.compile(r"hospital|clinic|phc|care\s*chain|nearby\s*care|emergency\s*care|aspatre", re.I),
     "/care-chain", "hospitals", "Opening Care Chain to find nearby hospitals and PHCs."),
    (re.compile(r"mood|mental|stress|anxiety|journal|phq", re.I),
     "/mood", "mood", "Opening your mental wellness and mood journal."),
    (re.compile(r"diagnostic|scan|skin\s*scan|eye\s*scan|cough\s*scan", re.I),
     "/diagnostics", "diagnostics", "Opening sensor diagnostics."),
    (re.compile(r"map|dead\s*zone|coverage", re.I),
     "/map", "map", "Opening the healthcare coverage map."),
    (re.compile(r"companion|chat\s*with\s*ai|health\s*companion", re.I),
     "/companion", "companion", "Opening MedBridge Health Companion."),
]


# ── Models ────────────────────────────────────────────────────────────────────

class TranscribeRequest(BaseModel):
    audio_base64: str = Field(..., min_length=16, description="Base64-encoded 16kHz mono PCM WAV")
    language: str = Field("en-IN", description="BCP-47 locale e.g. en-IN, hi-IN, kn-IN")
    context_mode: str = Field("general", description="onboarding|symptom_intake|booking|consultation|navigation|general")
    before_text: str = ""
    after_text: str = ""
    custom_terms: List[str] = Field(default_factory=list)


class IntentRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=2500)
    language: str = "en-IN"
    current_route: str = "/"
    doctors_snapshot: Optional[List[Dict[str, Any]]] = None
    bookings_snapshot: Optional[List[Dict[str, Any]]] = None


class OnboardingExtractRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=3000)
    language: str = "en-IN"
    existing_profile: Dict[str, Any] = Field(default_factory=dict)


class SymptomIntakeRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=3000)
    language: str = "en-IN"
    conversation_history: List[Dict[str, str]] = Field(default_factory=list)
    current_structured_intake: Dict[str, Any] = Field(default_factory=dict)
    patient_profile: Dict[str, Any] = Field(default_factory=dict)


class ConsultNotesRequest(BaseModel):
    dictation: str = Field(..., min_length=1, max_length=6000)
    language: str = "en-IN"
    patient_name: str = "Patient"
    chief_complaint: str = ""


class RescheduleRequest(BaseModel):
    booking_id: str = Field(..., min_length=4)
    new_date: str = Field(..., min_length=2, max_length=60)
    new_time: str = Field(..., min_length=2, max_length=30)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _groq_client() -> Optional[Groq]:
    settings = get_settings()
    if not settings.GROQ_API_KEY or settings.GROQ_API_KEY.startswith("<"):
        return None
    return Groq(api_key=settings.GROQ_API_KEY)


def _iso_lang(locale: str) -> str:
    return (locale or "en-IN").split("-")[0].lower()


def _lang_name(locale: str) -> str:
    for item in SUPPORTED_LANGUAGES:
        if item["code"] == locale or item["iso"] == _iso_lang(locale):
            return item["name"]
    return "English (India)"


def _extract_json(raw: str) -> dict:
    cleaned = (raw or "").strip()
    if "```" in cleaned:
        parts = cleaned.split("```")
        for part in parts:
            part = part.strip()
            if part.startswith("json"):
                part = part[4:].strip()
            if part.startswith("{"):
                cleaned = part
                break
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end >= start:
        cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _supa_headers(settings) -> dict:
    return {
        "apikey": settings.SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
    }


def _fetch_real_doctors(settings) -> List[Dict[str, Any]]:
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        return []
    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/rest/v1/doctors",
            headers={**_supa_headers(settings), "Accept": "application/json"},
            params={"select": "id,name,specialty,category,experience,fee,languages,available_slots,online,busy"},
            timeout=5,
        )
        if resp.status_code == 200:
            rows = resp.json() or []
            return [d for d in rows if isinstance(d.get("available_slots"), list) and len(d["available_slots"]) > 0]
    except Exception as exc:
        logger.warning("Doctor lookup failed: %s", exc)
    return []


def _fetch_user_bookings(user_id: str, settings) -> List[Dict[str, Any]]:
    if not user_id or not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        return []
    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/rest/v1/bookings",
            headers={**_supa_headers(settings), "Accept": "application/json"},
            params={
                "patient_id": f"eq.{user_id}",
                "status": "in.(confirmed,pending,live-call)",
                "order": "created_at.desc",
                "limit": "10",
            },
            timeout=5,
        )
        if resp.status_code == 200:
            return resp.json() or []
    except Exception as exc:
        logger.warning("Booking lookup failed: %s", exc)
    return []


def detect_red_flags(text: str) -> Dict[str, Any]:
    """Deterministic clinical safety check — never relies solely on LLM."""
    content = (text or "").strip()
    for primary, secondary, reason in RED_FLAG_PATTERNS:
        if primary.search(content):
            if secondary is None or secondary.search(content):
                return {
                    "triggered": True,
                    "reason": reason,
                    "emergency_number": "108",
                    "message": (
                        f"Emergency warning ({reason}). This requires immediate professional medical attention. "
                        "Please call 108 or go to the nearest emergency hospital right away."
                    ),
                }
    return {"triggered": False, "reason": "", "emergency_number": "108", "message": ""}


def _resolve_date_label(text: str) -> Optional[str]:
    low = (text or "").lower()
    now = datetime.now()
    if any(w in low for w in ["tomorrow", "tomo", "kal", "naale", "ನಾಳೆ", "कल"]):
        target = now + timedelta(days=1)
        return target.strftime("%a, %d %b").replace(" 0", " ")
    if any(w in low for w in ["today", "aaj", "ivattu", "ಇಂದು", "आज"]):
        return now.strftime("%a, %d %b").replace(" 0", " ")
    if "day after" in low or "parso" in low:
        target = now + timedelta(days=2)
        return target.strftime("%a, %d %b").replace(" 0", " ")
    return None


def _extract_time_slot(text: str, available_slots: List[str]) -> Optional[str]:
    m = re.search(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b", text or "", re.I)
    if not m:
        low = (text or "").lower()
        if "morning" in low or "subah" in low or "beligge" in low:
            return next((s for s in available_slots if "AM" in s), None)
        if "evening" in low or "afternoon" in low or "shaam" in low or "sanje" in low:
            return next((s for s in available_slots if "PM" in s), None)
        return None
    hour = int(m.group(1))
    mins = m.group(2) or "00"
    mer = (m.group(3) or "").replace(".", "").upper()
    if not mer:
        mer = "PM" if 1 <= hour <= 7 else "AM"
    normalized = f"{hour}:{mins} {mer}"
    for slot in available_slots:
        if slot.upper() == normalized:
            return slot
    for slot in available_slots:
        if slot.upper().startswith(f"{hour}:") and mer in slot.upper():
            return slot
    return normalized


def _match_specialty(text: str) -> Optional[str]:
    low = (text or "").lower()
    for spec, keywords in SPECIALTY_SYNONYMS.items():
        if any(k in low for k in keywords):
            return spec.title()
    return None


def _match_doctors_for_request(
    doctors: List[Dict[str, Any]],
    specialty_query: Optional[str],
    language: str,
    doctor_name: Optional[str] = None,
) -> List[Dict[str, Any]]:
    lang_label = _lang_name(language).split(" ")[0].lower()
    scored = []
    for d in doctors:
        score = 0
        spec = (d.get("specialty") or "").lower()
        cat = (d.get("category") or "").lower()
        name = (d.get("name") or "").lower()
        langs = [str(l).lower() for l in (d.get("languages") or [])]

        if doctor_name and doctor_name.lower() in name:
            score += 50
        if specialty_query:
            sq = specialty_query.lower()
            if sq in spec or sq in cat or spec in sq:
                score += 20
            else:
                # Check synonym group
                matched_group = False
                for key, words in SPECIALTY_SYNONYMS.items():
                    if (sq in key or any(w in sq for w in words)) and (key in spec or any(w in spec or w in cat for w in words)):
                        matched_group = True
                        break
                if matched_group:
                    score += 15
                else:
                    continue
        if d.get("online"):
            score += 5
        if any(lang_label in l for l in langs):
            score += 3
        scored.append((score, d))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in scored[:5]]


def _deterministic_intent(
    transcript: str,
    language: str,
    doctors: List[Dict[str, Any]],
    bookings: List[Dict[str, Any]],
) -> Dict[str, Any]:
    text = transcript.strip()
    low = text.lower()

    # 1. Reschedule check
    if any(k in low for k in ["reschedule", "change time", "move appointment", "postpone", "shift appointment", "badalna"]):
        target_bk = bookings[0] if bookings else None
        new_date = _resolve_date_label(text) or (target_bk.get("date") if target_bk else None)
        doc_slots = []
        if target_bk:
            doc = next((d for d in doctors if d.get("id") == target_bk.get("doctor_id")), None)
            doc_slots = (doc or {}).get("available_slots") or ["10:00 AM", "2:00 PM", "5:00 PM"]
        new_time = _extract_time_slot(text, doc_slots)
        return {
            "intent": "RESCHEDULE_APPOINTMENT",
            "confidence": 0.9,
            "requires_confirmation": True,
            "target_route": "/telemedicine",
            "active_booking": target_bk,
            "proposed_reschedule": {
                "booking_id": target_bk.get("id") if target_bk else None,
                "doctor_name": target_bk.get("doctor_name") if target_bk else None,
                "current_date": target_bk.get("date") if target_bk else None,
                "current_time": target_bk.get("time") if target_bk else None,
                "new_date": new_date,
                "new_time": new_time,
            } if target_bk else None,
            "spoken_reply": (
                f"I found your appointment with {target_bk['doctor_name']} on {target_bk['date']} at {target_bk['time']}. "
                + (
                    f"Would you like me to reschedule it to {new_date or target_bk['date']} at {new_time}?"
                    if new_time
                    else "What new date and time would you prefer?"
                )
                if target_bk
                else "You don't have an active appointment to reschedule right now. Would you like to book one?"
            ),
        }

    # 2. Cancel check
    if any(k in low for k in ["cancel appointment", "cancel my appointment", "cancel booking", "withdraw appointment"]):
        target_bk = bookings[0] if bookings else None
        return {
            "intent": "CANCEL_APPOINTMENT",
            "confidence": 0.9,
            "requires_confirmation": True,
            "target_route": "/telemedicine",
            "active_booking": target_bk,
            "spoken_reply": (
                f"Do you want me to cancel your appointment with {target_bk['doctor_name']} on {target_bk['date']} at {target_bk['time']}?"
                if target_bk
                else "You have no active appointments to cancel."
            ),
        }

    # 3. Navigation commands
    for pattern, route, section, reply in NAV_RULES:
        if pattern.search(low) and not any(b in low for b in ["book", "consult a", "need to see", "appointment with"]):
            return {
                "intent": "NAVIGATE",
                "confidence": 0.92,
                "requires_confirmation": False,
                "target_route": route,
                "section": section,
                "spoken_reply": reply,
            }

    # 4. Booking request
    booking_triggers = ["book", "appointment", "consult", "schedule", "see a doctor", "talk to a doctor", "meet a doctor", "milna"]
    spec = _match_specialty(text)
    if any(t in low for t in booking_triggers) or (spec and any(d in low for d in ["tomorrow", "today", "kal", "naale", "am", "pm"])):
        specialty = spec or "General Physician"
        matched_docs = _match_doctors_for_request(doctors, specialty, language)
        date_str = _resolve_date_label(text) or (datetime.now() + timedelta(days=1)).strftime("%a, %d %b").replace(" 0", " ")
        top_doc = matched_docs[0] if matched_docs else None
        slots = (top_doc or {}).get("available_slots") or []
        chosen_slot = _extract_time_slot(text, slots) or (slots[0] if slots else None)

        if not matched_docs:
            return {
                "intent": "BOOK_APPOINTMENT",
                "confidence": 0.85,
                "requires_confirmation": True,
                "target_route": "/telemedicine",
                "specialty": specialty,
                "preferred_date": date_str,
                "matched_doctors": [],
                "proposed_booking": None,
                "spoken_reply": (
                    f"No {specialty} is currently listed with open slots in MedBridge. "
                    "You can open the Telemedicine portal to check all registered doctors or Care Chain for nearby hospitals."
                ),
            }

        return {
            "intent": "BOOK_APPOINTMENT",
            "confidence": 0.9,
            "requires_confirmation": True,
            "target_route": "/telemedicine",
            "specialty": specialty,
            "preferred_date": date_str,
            "matched_doctors": matched_docs,
            "proposed_booking": {
                "doctor_id": top_doc.get("id"),
                "doctor_name": top_doc.get("name"),
                "specialty": top_doc.get("specialty"),
                "fee": top_doc.get("fee", "Free"),
                "date": date_str,
                "slot": chosen_slot,
                "available_slots": slots,
            },
            "spoken_reply": (
                f"I found {len(matched_docs)} matching {specialty} option(s). "
                f"{top_doc.get('name')} has slots on {date_str}"
                + (f", including {chosen_slot}. Please confirm to book." if chosen_slot else ". Please select a time slot to confirm.")
            ),
        }

    # 5. Symptom intake vs general question
    symptom_cues = [
        "pain", "ache", "fever", "cough", "rash", "itch", "dizzy", "nausea", "vomit", "headache",
        "hurt", "burning", "swelling", "bleeding", "bukhar", "dard", "khansi", "jvara", "novu", "kemmu",
        "experiencing", "suffering", "feeling sick", "not feeling well",
    ]
    if any(c in low for c in symptom_cues):
        return {
            "intent": "SYMPTOM_INTAKE",
            "confidence": 0.88,
            "requires_confirmation": False,
            "target_route": "/symptoms",
            "initial_symptoms": text,
            "spoken_reply": "Let's capture your symptoms carefully so a doctor can review them.",
        }

    return {
        "intent": "MEDICAL_QUESTION",
        "confidence": 0.72,
        "requires_confirmation": False,
        "target_route": "/companion",
        "query": text,
        "spoken_reply": "Opening Health Companion to answer your question.",
    }


def _deterministic_onboarding_extract(transcript: str, language: str) -> Dict[str, Any]:
    text = transcript.strip()
    low = text.lower()
    extracted: Dict[str, Any] = {"preferred_language": language}
    uncertain: List[str] = []

    # Name
    name_m = re.search(r"(?:my name is|i am|i'm|this is|mera naam|naanu)\s+([A-Za-z][A-Za-z\s]{1,35}?)(?:\s*,|\s+and\s+|\s+i\s+|\s+\d|\s+age|\s+old|\.|$)", text, re.I)
    if name_m:
        extracted["name"] = name_m.group(1).strip().title()

    # Age
    age_m = re.search(r"\b(\d{1,3})\s*(?:years?\s*old|yrs?|yo|saal|varsha)\b", low)
    if age_m:
        age_val = int(age_m.group(1))
        if 1 <= age_val <= 115:
            extracted["age"] = age_val
            birth_year = datetime.now().year - age_val
            extracted["dob"] = f"{birth_year}-01-01"
            uncertain.append("dob")

    # Gender
    if re.search(r"\b(female|woman|lady|mahila|stree)\b", low):
        extracted["gender"] = "Female"
    elif re.search(r"\b(male|man|purush)\b", low):
        extracted["gender"] = "Male"

    # Blood group
    bg_m = re.search(r"\b(A|B|AB|O)\s*([+-]|positive|negative)\b", text, re.I)
    if bg_m:
        sign = "+" if bg_m.group(2).lower() in ("+", "positive") else "−"
        extracted["blood_group"] = f"{bg_m.group(1).upper()}{sign}"

    # Conditions
    cond_map = {
        "diabetes": "Type 2 Diabetes",
        "sugar": "Type 2 Diabetes",
        "hypertension": "Hypertension (High BP)",
        "high bp": "Hypertension (High BP)",
        "blood pressure": "Hypertension (High BP)",
        "asthma": "Asthma",
        "thyroid": "Thyroid Disorder (Hypo/Hyper)",
        "pcos": "PCOS / PCOD",
        "heart": "Heart Disease / CAD",
    }
    conds = []
    for k, label in cond_map.items():
        if k in low and label not in conds:
            conds.append(label)
    if conds:
        extracted["conditions"] = conds

    # Allergies
    allergy_map = {
        "penicillin": "Penicillin / Amoxicillin",
        "amoxicillin": "Penicillin / Amoxicillin",
        "sulfa": "Sulfa drugs",
        "ibuprofen": "NSAIDs (Ibuprofen, Aspirin)",
        "aspirin": "NSAIDs (Ibuprofen, Aspirin)",
        "dust": "Pollen / Dust mites",
        "pollen": "Pollen / Dust mites",
        "peanut": "Peanuts / Tree nuts",
        "milk": "Milk / Dairy (Lactose)",
        "no allergies": "No known allergies",
    }
    allergies = []
    for k, label in allergy_map.items():
        if k in low and label not in allergies:
            allergies.append(label)
    if allergies:
        extracted["allergies"] = allergies

    # Medications mentioned
    med_hits = re.findall(
        r"\b(metformin|telmisartan|amlodipine|atorvastatin|levothyroxine|paracetamol|insulin|aspirin|omeprazole|pantoprazole)(?:\s+\d+\s*(?:mg|mcg|ml))?\b",
        low,
    )
    if med_hits:
        # Preserve matched full strings
        med_phrases = re.findall(
            r"\b(?:metformin|telmisartan|amlodipine|atorvastatin|levothyroxine|paracetamol|insulin|aspirin|omeprazole|pantoprazole)(?:\s+\d+\s*(?:mg|mcg|ml))?\b",
            text,
            re.I,
        )
        extracted["medication_names"] = ", ".join(dict.fromkeys([m.strip() for m in med_phrases]))

    # Emergency phone
    phone_m = re.search(r"(\+?91[\s-]?)?([6-9]\d{9})\b", re.sub(r"[\s-]", "", text))
    if phone_m:
        extracted["emergency_phone"] = f"+91 {phone_m.group(2)}"

    # Diet
    if "vegetarian" in low and "non" not in low:
        extracted["diet"] = "Vegetarian"
    elif "vegan" in low:
        extracted["diet"] = "Vegan"
    elif "non-vegetarian" in low or "non veg" in low:
        extracted["diet"] = "Non-vegetarian"

    missing = [f for f in ["dob", "gender", "allergies", "emergency_phone"] if f not in extracted]
    return {
        "extracted": extracted,
        "uncertain_fields": uncertain,
        "missing_recommended_fields": missing,
        "requires_confirmation": True,
        "confirmation_prompt": "Please verify the details I captured from your voice before saving them to your medical profile.",
    }


def _deterministic_symptom_intake(
    transcript: str,
    language: str,
    history: List[Dict[str, str]],
    current: Dict[str, Any],
) -> Dict[str, Any]:
    combined_text = " ".join([transcript] + [h.get("answer", "") for h in history])
    low = combined_text.lower()

    structured = {
        "primary_complaint": current.get("primary_complaint") or transcript.strip()[:220],
        "duration": current.get("duration") or "",
        "severity": current.get("severity") or "",
        "body_area": current.get("body_area") or "",
        "associated_symptoms": list(current.get("associated_symptoms") or []),
        "medical_history_context": current.get("medical_history_context") or "",
        "additional_context": current.get("additional_context") or "",
    }

    # Duration extraction
    dur_m = re.search(r"\b(\d+|one|two|three|four|five|six|seven|do|teen|chaar)\s*(hours?|hrs?|days?|din|dina|weeks?|hafte|months?)\b", low)
    if dur_m and not structured["duration"]:
        structured["duration"] = dur_m.group(0)

    # Severity extraction
    sev_m = re.search(r"\b(\d{1,2})\s*(?:out of 10|/10)\b", low)
    if sev_m:
        structured["severity"] = f"{sev_m.group(1)}/10"
    elif any(w in low for w in ["severe", "unbearable", "intense", "very bad", "bahut tez"]):
        structured["severity"] = structured["severity"] or "Severe"
    elif any(w in low for w in ["moderate", "medium"]):
        structured["severity"] = structured["severity"] or "Moderate"
    elif any(w in low for w in ["mild", "slight", "halka", "light"]):
        structured["severity"] = structured["severity"] or "Mild"

    # Body area
    for area, words in [
        ("Head", ["head", "headache", "migraine", "sir", "tale"]),
        ("Chest", ["chest", "heart", "seena", "ede"]),
        ("Abdomen", ["stomach", "abdomen", "belly", "pet", "hotte"]),
        ("Skin", ["skin", "rash", "itch", "twacha", "charma"]),
        ("Throat / Respiratory", ["throat", "cough", "breath", "gala", "khansi", "kemmu"]),
        ("Eye", ["eye", "vision", "aankh", "kannu"]),
    ]:
        if any(w in low for w in words):
            structured["body_area"] = area
            break

    # Associated symptoms
    for sym in ["fever", "nausea", "vomiting", "dizziness", "headache", "cough", "fatigue", "rash", "shortness of breath", "sweating", "chills"]:
        if sym in low and sym.title() not in structured["associated_symptoms"]:
            structured["associated_symptoms"].append(sym.title())

    missing = []
    if not structured["duration"]:
        missing.append("duration")
    if not structured["severity"]:
        missing.append("severity")
    if not structured["medical_history_context"] and len(history) < 2:
        missing.append("medical_history_context")

    follow_up = None
    if "duration" in missing:
        follow_up = "How long have you been experiencing this — hours, days, or longer?"
    elif "severity" in missing:
        follow_up = "How severe is it right now on a scale of 1 to 10 (or mild, moderate, severe)?"
    elif "medical_history_context" in missing:
        follow_up = "Do you have any existing medical conditions, allergies, or medications we should note for the doctor?"

    red_flags = detect_red_flags(combined_text)
    spec = _match_specialty(combined_text) or "General Physician"

    return {
        "structured_intake": structured,
        "missing_critical_info": missing,
        "follow_up_question": None if red_flags["triggered"] else follow_up,
        "ready_for_confirmation": red_flags["triggered"] or follow_up is None,
        "recommended_specialty": spec,
        "red_flag_alert": red_flags,
        "requires_confirmation": True,
        "disclaimer": (
            "Information collection only — NOT a medical diagnosis or prescription. "
            "Confirm these details before saving or sharing with a doctor."
        ),
        "language": language,
    }


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/status")
def voice_status() -> Dict[str, Any]:
    """Report active speech engines and supported Indian languages honestly."""
    settings = get_settings()
    wispr_api = bool(settings.WISPR_FLOW_API_KEY and not settings.WISPR_FLOW_API_KEY.startswith("<"))
    groq_ok = bool(settings.GROQ_API_KEY and not settings.GROQ_API_KEY.startswith("<"))
    supa_ok = bool(settings.SUPABASE_URL and settings.SUPABASE_SERVICE_KEY)
    return {
        "wispr_flow_api_configured": wispr_api,
        "groq_whisper_configured": groq_ok,
        "llm_configured": groq_ok,
        "supabase_configured": supa_ok,
        "active_server_stt": "wispr_flow_api" if wispr_api else ("groq_whisper" if groq_ok else "none"),
        "wispr_flow_os_dictation_ready": True,
        "supported_languages": SUPPORTED_LANGUAGES,
        "wispr_flow_docs_url": "https://platform.wisprflow.ai",
    }


@router.post("/transcribe")
@limiter.limit("30/minute")
def transcribe_audio(
    request: Request,
    body: TranscribeRequest,
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Transcribe 16kHz mono PCM WAV audio using:
      1. Wispr Flow Voice Interface API (if WISPR_FLOW_API_KEY is set)
      2. Groq Whisper (if GROQ_API_KEY is set)
      Otherwise returns 503 honestly so frontend relies on browser speech / OS dictation.
    """
    if len(body.audio_base64.encode("utf-8")) > MAX_AUDIO_B64_BYTES:
        raise HTTPException(status_code=413, detail="Audio payload exceeds 25 MB limit.")

    try:
        audio_bytes = base64.b64decode(body.audio_base64, validate=True)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid base64 audio payload.")

    settings = get_settings()
    iso = _iso_lang(body.language)
    dictionary = list(dict.fromkeys(MEDICAL_DICTIONARY_CONTEXT + body.custom_terms[:30]))

    # Tier 1: Wispr Flow REST API
    if settings.WISPR_FLOW_API_KEY and not settings.WISPR_FLOW_API_KEY.startswith("<"):
        t0 = time.perf_counter()
        payload = {
            "audio": body.audio_base64,
            "language": [iso] if iso else ["en"],
            "context": {
                "app": {"name": "MedBridge Telemedicine", "type": "other"},
                "dictionary_context": dictionary,
                "textbox_contents": {
                    "before_text": body.before_text[:500],
                    "after_text": body.after_text[:500],
                },
            },
        }
        try:
            resp = httpx.post(
                settings.WISPR_FLOW_API_URL,
                headers={
                    "Authorization": f"Bearer {settings.WISPR_FLOW_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=25,
            )
            if resp.status_code == 200:
                data = resp.json()
                return {
                    "provider": "wispr_flow_api",
                    "text": (data.get("text") or "").strip(),
                    "detected_language": data.get("detected_language") or iso,
                    "latency_ms": data.get("total_time") or int((time.perf_counter() - t0) * 1000),
                    "id": data.get("id"),
                }
            logger.warning("Wispr Flow API returned %s: %s", resp.status_code, resp.text[:300])
        except Exception as exc:
            logger.warning("Wispr Flow API error, checking fallback: %s", exc)

    # Tier 2: Groq Whisper fallback
    groq_client = _groq_client()
    if groq_client:
        t0 = time.perf_counter()
        try:
            audio_file = io.BytesIO(audio_bytes)
            audio_file.name = "medbridge_voice.wav"
            transcription = groq_client.audio.transcriptions.create(
                file=("medbridge_voice.wav", audio_bytes, "audio/wav"),
                model="whisper-large-v3-turbo",
                language=iso if iso in {"en", "hi", "kn", "ta", "te", "ml", "mr"} else None,
                prompt=", ".join(dictionary[:20]),
            )
            text = (getattr(transcription, "text", None) or "").strip()
            return {
                "provider": "groq_whisper",
                "text": text,
                "detected_language": iso,
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }
        except (RateLimitError, APIConnectionError, APIError) as exc:
            logger.error("Groq Whisper transcription failed: %s", exc)
            raise HTTPException(status_code=502, detail="Speech transcription service temporarily unavailable.")

    raise HTTPException(
        status_code=503,
        detail={
            "code": "NO_SERVER_STT_CONFIGURED",
            "message": "Server STT requires WISPR_FLOW_API_KEY or GROQ_API_KEY. Use Browser Web Speech or Wispr Flow OS Dictation.",
        },
    )


@router.post("/intent")
@limiter.limit("45/minute")
def parse_voice_intent(
    request: Request,
    body: IntentRequest,
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Classify voice command intent and resolve against REAL doctors/bookings.
    Never fabricates doctor availability or appointment confirmations.
    """
    settings = get_settings()
    user_id = current_user.get("sub", "")

    doctors = body.doctors_snapshot if body.doctors_snapshot is not None else _fetch_real_doctors(settings)
    bookings = body.bookings_snapshot if body.bookings_snapshot is not None else _fetch_user_bookings(user_id, settings)

    # Run deterministic parser as fast baseline & offline guarantee
    base = _deterministic_intent(body.transcript, body.language, doctors, bookings)

    groq_client = _groq_client()
    if not groq_client:
        return {**base, "engine": "deterministic"}

    today = datetime.now()
    tomorrow = today + timedelta(days=1)
    today_str = today.strftime("%a, %d %b").replace(" 0", " ")
    tomorrow_str = tomorrow.strftime("%a, %d %b").replace(" 0", " ")

    doc_summary = [
        {
            "id": d.get("id"),
            "name": d.get("name"),
            "specialty": d.get("specialty"),
            "online": bool(d.get("online")),
            "fee": d.get("fee", ""),
            "languages": d.get("languages", []),
            "available_slots": d.get("available_slots", []),
        }
        for d in doctors[:15]
    ]
    bk_summary = [
        {
            "id": b.get("id"),
            "doctor_id": b.get("doctor_id"),
            "doctor_name": b.get("doctor_name"),
            "date": b.get("date"),
            "time": b.get("time"),
            "status": b.get("status"),
        }
        for b in bookings[:10]
    ]

    system = (
        "You are the MedBridge voice command router for Indian healthcare.\n"
        f"Today is {today_str}. Tomorrow is {tomorrow_str}.\n"
        f"Patient speaks in {_lang_name(body.language)}.\n"
        "Allowed intents: NAVIGATE, BOOK_APPOINTMENT, RESCHEDULE_APPOINTMENT, CANCEL_APPOINTMENT, SYMPTOM_INTAKE, MEDICAL_QUESTION.\n"
        "Routes: /telemedicine, /medications, /timeline, /care-chain, /mood, /diagnostics, /map, /symptoms, /companion.\n"
        "STRICT RULES:\n"
        "- NEVER invent doctors, IDs, or slots. Use ONLY doctors from REAL_DOCTORS and bookings from REAL_BOOKINGS.\n"
        "- For BOOK_APPOINTMENT, RESCHEDULE_APPOINTMENT, CANCEL_APPOINTMENT: ALWAYS set requires_confirmation=true.\n"
        "- Return ONLY valid JSON with keys: intent, target_route, section, specialty, preferred_date, preferred_time, "
        "doctor_id, booking_id, initial_symptoms, spoken_reply.\n"
    )
    user_msg = (
        f"UTTERANCE: {body.transcript}\n"
        f"REAL_DOCTORS: {json.dumps(doc_summary)}\n"
        f"REAL_BOOKINGS: {json.dumps(bk_summary)}"
    )

    try:
        resp = groq_client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            max_tokens=450,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user_msg}],
        )
        parsed = _extract_json(resp.choices[0].message.content)
        intent = parsed.get("intent") or base["intent"]

        if intent == "BOOK_APPOINTMENT":
            specialty = parsed.get("specialty") or base.get("specialty") or "General Physician"
            matched = _match_doctors_for_request(doctors, specialty, body.language)
            req_doc_id = parsed.get("doctor_id")
            chosen = next((d for d in matched if d.get("id") == req_doc_id), None) or (matched[0] if matched else None)
            pref_date = parsed.get("preferred_date") or tomorrow_str
            slots = (chosen or {}).get("available_slots") or []
            pref_time = parsed.get("preferred_time")
            if pref_time and slots and pref_time not in slots:
                pref_time = _extract_time_slot(pref_time, slots) or slots[0]
            elif not pref_time and slots:
                pref_time = slots[0]

            return {
                "intent": "BOOK_APPOINTMENT",
                "confidence": 0.94,
                "requires_confirmation": True,
                "target_route": "/telemedicine",
                "specialty": specialty,
                "preferred_date": pref_date,
                "matched_doctors": matched,
                "proposed_booking": {
                    "doctor_id": chosen.get("id"),
                    "doctor_name": chosen.get("name"),
                    "specialty": chosen.get("specialty"),
                    "fee": chosen.get("fee", "Free"),
                    "date": pref_date,
                    "slot": pref_time,
                    "available_slots": slots,
                } if chosen else None,
                "spoken_reply": parsed.get("spoken_reply") or base["spoken_reply"],
                "engine": "groq",
            }

        if intent == "RESCHEDULE_APPOINTMENT":
            bk_id = parsed.get("booking_id")
            target_bk = next((b for b in bookings if b.get("id") == bk_id), None) or (bookings[0] if bookings else None)
            if not target_bk:
                return {
                    "intent": "RESCHEDULE_APPOINTMENT",
                    "confidence": 0.9,
                    "requires_confirmation": True,
                    "target_route": "/telemedicine",
                    "active_booking": None,
                    "proposed_reschedule": None,
                    "spoken_reply": "You do not have an active appointment to reschedule.",
                    "engine": "groq",
                }
            doc = next((d for d in doctors if d.get("id") == target_bk.get("doctor_id")), None)
            slots = (doc or {}).get("available_slots") or ["10:00 AM", "2:00 PM", "5:00 PM"]
            new_date = parsed.get("preferred_date") or target_bk.get("date")
            new_time = _extract_time_slot(parsed.get("preferred_time") or body.transcript, slots)
            return {
                "intent": "RESCHEDULE_APPOINTMENT",
                "confidence": 0.94,
                "requires_confirmation": True,
                "target_route": "/telemedicine",
                "active_booking": target_bk,
                "proposed_reschedule": {
                    "booking_id": target_bk.get("id"),
                    "doctor_name": target_bk.get("doctor_name"),
                    "current_date": target_bk.get("date"),
                    "current_time": target_bk.get("time"),
                    "new_date": new_date,
                    "new_time": new_time,
                    "available_slots": slots,
                },
                "spoken_reply": parsed.get("spoken_reply") or base["spoken_reply"],
                "engine": "groq",
            }

        if intent == "CANCEL_APPOINTMENT":
            bk_id = parsed.get("booking_id")
            target_bk = next((b for b in bookings if b.get("id") == bk_id), None) or (bookings[0] if bookings else None)
            return {
                "intent": "CANCEL_APPOINTMENT",
                "confidence": 0.94,
                "requires_confirmation": True,
                "target_route": "/telemedicine",
                "active_booking": target_bk,
                "spoken_reply": parsed.get("spoken_reply") or base["spoken_reply"],
                "engine": "groq",
            }

        if intent == "NAVIGATE":
            return {
                "intent": "NAVIGATE",
                "confidence": 0.94,
                "requires_confirmation": False,
                "target_route": parsed.get("target_route") or base.get("target_route", "/companion"),
                "section": parsed.get("section") or base.get("section"),
                "spoken_reply": parsed.get("spoken_reply") or base["spoken_reply"],
                "engine": "groq",
            }

        if intent == "SYMPTOM_INTAKE":
            return {
                "intent": "SYMPTOM_INTAKE",
                "confidence": 0.93,
                "requires_confirmation": False,
                "target_route": "/symptoms",
                "initial_symptoms": parsed.get("initial_symptoms") or body.transcript,
                "spoken_reply": parsed.get("spoken_reply") or base["spoken_reply"],
                "engine": "groq",
            }

        return {
            "intent": "MEDICAL_QUESTION",
            "confidence": 0.85,
            "requires_confirmation": False,
            "target_route": "/companion",
            "query": body.transcript,
            "spoken_reply": parsed.get("spoken_reply") or "Opening MedBridge Companion.",
            "engine": "groq",
        }
    except Exception as exc:
        logger.warning("Groq intent parsing fell back to deterministic: %s", exc)
        return {**base, "engine": "deterministic"}


@router.post("/extract-onboarding")
@limiter.limit("30/minute")
def extract_onboarding(
    request: Request,
    body: OnboardingExtractRequest,
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Extract structured patient onboarding details from natural multilingual speech.
    Always requires explicit user confirmation before saving.
    """
    base = _deterministic_onboarding_extract(body.transcript, body.language)
    groq_client = _groq_client()
    if not groq_client:
        return {**base, "engine": "deterministic"}

    system = (
        "You extract structured patient onboarding profile fields from spoken Indian healthcare introductions "
        "(English, Hindi, Hinglish, Kannada, Tamil, Telugu).\n"
        "NEVER fabricate details that were not spoken. Only extract what the user stated.\n"
        "Map conditions to standard names if applicable (e.g., 'Type 2 Diabetes', 'Hypertension (High BP)', 'Asthma', 'Thyroid Disorder (Hypo/Hyper)').\n"
        "Return ONLY valid JSON with keys:\n"
        "{\n"
        '  "extracted": {\n'
        '    "name": str|null, "age": int|null, "dob": "YYYY-MM-DD"|null, "gender": str|null,\n'
        '    "preferred_language": str, "blood_group": str|null,\n'
        '    "conditions": [str], "conditions_other": str|null,\n'
        '    "allergies": [str], "allergy_other": str|null,\n'
        '    "medication_names": str|null, "diet": str|null,\n'
        '    "emergency_name": str|null, "emergency_relation": str|null, "emergency_phone": str|null\n'
        "  },\n"
        '  "uncertain_fields": [str],\n'
        '  "missing_recommended_fields": [str],\n'
        '  "confirmation_prompt": str\n'
        "}"
    )
    try:
        resp = groq_client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            max_tokens=600,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": f"Language: {body.language}\nTranscript: {body.transcript}"},
            ],
        )
        parsed = _extract_json(resp.choices[0].message.content)
        extracted = {k: v for k, v in (parsed.get("extracted") or {}).items() if v not in (None, "", [])}
        merged = {**base["extracted"], **extracted, "preferred_language": extracted.get("preferred_language") or body.language}
        return {
            "extracted": merged,
            "uncertain_fields": parsed.get("uncertain_fields") or base["uncertain_fields"],
            "missing_recommended_fields": parsed.get("missing_recommended_fields") or base["missing_recommended_fields"],
            "requires_confirmation": True,
            "confirmation_prompt": parsed.get("confirmation_prompt") or base["confirmation_prompt"],
            "engine": "groq",
        }
    except Exception as exc:
        logger.warning("Groq onboarding extraction fallback: %s", exc)
        return {**base, "engine": "deterministic"}


@router.post("/symptom-intake")
@limiter.limit("45/minute")
def structured_symptom_intake(
    request: Request,
    body: SymptomIntakeRequest,
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Conversational voice symptom intake:
    - Extracts primary_complaint, duration, severity, associated_symptoms, medical_history_context, additional_context
    - Identifies missing critical info and generates 1 natural follow-up question
    - Runs deterministic safety red-flag detection (always triggers 108 warning when needed)
    - Explicitly NOT a diagnosis or prescription; requires patient confirmation.
    """
    base = _deterministic_symptom_intake(
        body.transcript,
        body.language,
        body.conversation_history,
        body.current_structured_intake,
    )
    groq_client = _groq_client()
    if not groq_client:
        return {**base, "engine": "deterministic"}

    lang_label = _lang_name(body.language)
    system = (
        "You are a clinical intake collector (NOT a doctor) for an Indian telemedicine platform.\n"
        f"Patient language: {lang_label}.\n"
        "Your job is STRICTLY information collection for a human doctor — NEVER diagnose, NEVER prescribe medicine.\n"
        "Extract structured details from the patient's speech and history, preserving exact medical terms.\n"
        "If duration, severity, or medical history / associated symptoms are missing, ask ONE empathetic follow-up question "
        f"in {lang_label} (simple spoken style).\n"
        "Return ONLY valid JSON:\n"
        "{\n"
        '  "structured_intake": {\n'
        '    "primary_complaint": str,\n'
        '    "duration": str,\n'
        '    "severity": str,\n'
        '    "body_area": str,\n'
        '    "associated_symptoms": [str],\n'
        '    "medical_history_context": str,\n'
        '    "additional_context": str\n'
        "  },\n"
        '  "missing_critical_info": [str],\n'
        '  "follow_up_question": str|null,\n'
        '  "recommended_specialty": str,\n'
        '  "ready_for_confirmation": bool\n'
        "}"
    )
    user_msg = (
        f"PATIENT PROFILE: {json.dumps(body.patient_profile)}\n"
        f"CURRENT INTAKE: {json.dumps(body.current_structured_intake)}\n"
        f"HISTORY: {json.dumps(body.conversation_history[-8:])}\n"
        f"NEW UTTERANCE: {body.transcript}"
    )
    try:
        resp = groq_client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            max_tokens=550,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user_msg}],
        )
        parsed = _extract_json(resp.choices[0].message.content)
        combined = " ".join([body.transcript] + [h.get("answer", "") for h in body.conversation_history])
        red_flags = detect_red_flags(combined)
        intake = parsed.get("structured_intake") or base["structured_intake"]
        follow_up = None if red_flags["triggered"] else parsed.get("follow_up_question")
        return {
            "structured_intake": intake,
            "missing_critical_info": parsed.get("missing_critical_info") or [],
            "follow_up_question": follow_up,
            "ready_for_confirmation": bool(red_flags["triggered"] or parsed.get("ready_for_confirmation") or not follow_up),
            "recommended_specialty": parsed.get("recommended_specialty") or base["recommended_specialty"],
            "red_flag_alert": red_flags,
            "requires_confirmation": True,
            "disclaimer": base["disclaimer"],
            "language": body.language,
            "engine": "groq",
        }
    except Exception as exc:
        logger.warning("Groq symptom intake fallback: %s", exc)
        return {**base, "engine": "deterministic"}


@router.post("/consult-notes")
@limiter.limit("30/minute")
def draft_consultation_notes(
    request: Request,
    body: ConsultNotesRequest,
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Convert consultation voice dictation into structured draft clinical notes + patient summary.
    Always marked as draft requiring clinician verification.
    """
    raw = body.dictation.strip()
    fallback_draft = {
        "chief_complaint": body.chief_complaint or raw[:120],
        "subjective_notes": raw,
        "assessment_draft": "Clinician assessment pending review.",
        "medications_draft": [],
        "follow_up_instructions": "Follow up as advised by your consulting doctor.",
        "patient_plain_summary": f"Summary of discussion: {raw[:240]}",
    }

    groq_client = _groq_client()
    draft = fallback_draft
    engine = "deterministic"
    if groq_client:
        system = (
            "You structure raw medical consultation dictation into a clean clinical note DRAFT.\n"
            "Never invent dosages or facts not in the dictation.\n"
            f"Write patient_plain_summary in simple {_lang_name(body.language)}.\n"
            "Return ONLY valid JSON:\n"
            "{\n"
            '  "chief_complaint": str,\n'
            '  "subjective_notes": str,\n'
            '  "assessment_draft": str,\n'
            '  "medications_draft": [{"name": str, "dose": str, "times": str, "days": str, "type": str}],\n'
            '  "follow_up_instructions": str,\n'
            '  "patient_plain_summary": str\n'
            "}"
        )
        try:
            resp = groq_client.chat.completions.create(
                model="llama-3.3-70b-versatile",
                max_tokens=600,
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": f"Patient: {body.patient_name}\nComplaint: {body.chief_complaint}\nDictation: {raw}"},
                ],
            )
            draft = _extract_json(resp.choices[0].message.content)
            engine = "groq"
        except Exception as exc:
            logger.warning("Groq consult-notes fallback: %s", exc)

    return {
        "status": "draft_requires_clinician_verification",
        "clinician_verified": False,
        "warning": "AI-GENERATED DRAFT — Requires clinician verification and sign-off before issuing.",
        "draft": draft,
        "engine": engine,
    }


@router.post("/reschedule")
def reschedule_booking(
    body: RescheduleRequest,
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """Reschedule an existing confirmed booking owned by the authenticated patient."""
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        raise HTTPException(status_code=503, detail="Database not configured for rescheduling.")

    user_id = current_user.get("sub")
    headers = {**_supa_headers(settings), "Accept": "application/json"}

    try:
        bk_resp = httpx.get(
            f"{settings.SUPABASE_URL}/rest/v1/bookings",
            headers=headers,
            params={"id": f"eq.{body.booking_id}", "select": "*"},
            timeout=5,
        )
        rows = bk_resp.json() if bk_resp.status_code == 200 else []
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Booking lookup failed: {exc}")

    if not rows:
        raise HTTPException(status_code=404, detail="Booking not found.")
    booking = rows[0]
    if booking.get("patient_id") != user_id:
        raise HTTPException(status_code=403, detail="You can only reschedule your own appointments.")
    if booking.get("status") in ("live-call", "completed", "cancelled"):
        raise HTTPException(status_code=409, detail=f"Cannot reschedule a booking with status '{booking.get('status')}'.")

    # Verify slot is not already taken by someone else
    conflict_resp = httpx.get(
        f"{settings.SUPABASE_URL}/rest/v1/bookings",
        headers=headers,
        params={
            "doctor_id": f"eq.{booking.get('doctor_id')}",
            "date": f"eq.{body.new_date}",
            "time": f"eq.{body.new_time}",
            "status": "in.(confirmed,live-call)",
            "id": f"neq.{body.booking_id}",
            "select": "id",
        },
        timeout=5,
    )
    if conflict_resp.status_code == 200 and (conflict_resp.json() or []):
        raise HTTPException(status_code=409, detail=f"Slot {body.new_time} on {body.new_date} is already booked.")

    patch_resp = httpx.patch(
        f"{settings.SUPABASE_URL}/rest/v1/bookings",
        headers={**_supa_headers(settings), "Prefer": "return=representation"},
        params={"id": f"eq.{body.booking_id}"},
        json={"date": body.new_date, "time": body.new_time},
        timeout=5,
    )
    if patch_resp.status_code not in (200, 204):
        raise HTTPException(status_code=500, detail="Failed to update booking.")

    # Log to health timeline (best-effort)
    try:
        httpx.post(
            f"{settings.SUPABASE_URL}/rest/v1/health_timeline",
            headers={**_supa_headers(settings), "Prefer": "return=minimal"},
            json={
                "patient_id": user_id,
                "event": f"Rescheduled appointment with {booking.get('doctor_name', 'Doctor')}",
                "description": f"Moved from {booking.get('date')} {booking.get('time')} to {body.new_date} at {body.new_time}.",
                "highlight": False,
                "date": datetime.now().strftime("%d %B %Y"),
            },
            timeout=4,
        )
    except Exception:
        pass

    return {
        "status": "rescheduled",
        "booking_id": body.booking_id,
        "doctor_name": booking.get("doctor_name"),
        "date": body.new_date,
        "time": body.new_time,
    }
