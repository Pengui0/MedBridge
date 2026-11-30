"""
Comprehensive tests for MedBridge Voice-First APIs & Wispr Flow integration.
Tests route registration, auth validation, Wispr Flow API payload construction,
multilingual intent routing, onboarding extraction, symptom intake + red-flag
safety checks, consultation note draft verification, and appointment rescheduling.
"""
import base64
import os
import sys
from unittest.mock import MagicMock

import jwt as pyjwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from starlette.requests import Request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from backend.api.routes_voice import (
    ConsultNotesRequest,
    IntentRequest,
    OnboardingExtractRequest,
    RescheduleRequest,
    SymptomIntakeRequest,
    TranscribeRequest,
    detect_red_flags,
    draft_consultation_notes,
    extract_onboarding,
    parse_voice_intent,
    reschedule_booking,
    structured_symptom_intake,
    transcribe_audio,
    voice_status,
)
from backend.core.config import get_settings
from backend.core.security import get_current_user
from backend.main import app

TEST_SECRET = "test_jwt_secret_at_least_32_chars_long_x"


def make_token(sub="user-123", email="patient@example.com", role="citizen"):
    return pyjwt.encode(
        {
            "sub": sub,
            "email": email,
            "aud": "authenticated",
            "user_metadata": {"role": role},
        },
        TEST_SECRET,
        algorithm="HS256",
    )


def dummy_request(path="/api/voice/test"):
    return Request({"type": "http", "method": "POST", "path": path, "headers": [], "client": ("127.0.0.1", 12345)})


def dummy_user(sub="user-123"):
    return {"sub": sub, "email": "patient@example.com"}


@pytest.fixture(autouse=True)
def reset_settings_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", TEST_SECRET)
    monkeypatch.setenv("GROQ_API_KEY", "")
    monkeypatch.setenv("WISPR_FLOW_API_KEY", "")
    monkeypatch.setenv("SUPABASE_URL", "")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


class TestAppWiringAndSecurity:
    def test_voice_routes_mounted_on_app(self):
        paths = set(app.openapi()["paths"].keys())
        for expected in [
            "/api/voice/status",
            "/api/voice/transcribe",
            "/api/voice/intent",
            "/api/voice/extract-onboarding",
            "/api/voice/symptom-intake",
            "/api/voice/consult-notes",
            "/api/voice/reschedule",
        ]:
            assert expected in paths

    def test_auth_dependency_requires_bearer_token(self):
        with pytest.raises(HTTPException) as exc:
            get_current_user(None)
        assert exc.value.status_code == 401

    def test_auth_dependency_decodes_valid_token(self):
        tok = make_token(sub="patient-42")
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=tok)
        user = get_current_user(creds)
        assert user["sub"] == "patient-42"


class TestVoiceStatus:
    def test_status_reports_honest_unconfigured_providers(self):
        data = voice_status()
        assert data["wispr_flow_api_configured"] is False
        assert data["groq_whisper_configured"] is False
        assert data["active_server_stt"] == "none"
        assert data["wispr_flow_os_dictation_ready"] is True
        codes = [l["code"] for l in data["supported_languages"]]
        assert "en-IN" in codes and "hi-IN" in codes and "kn-IN" in codes

    def test_status_detects_wispr_key_without_leaking_secret(self, monkeypatch):
        monkeypatch.setenv("WISPR_FLOW_API_KEY", "wf_secret_12345")
        get_settings.cache_clear()
        data = voice_status()
        assert data["wispr_flow_api_configured"] is True
        assert data["active_server_stt"] == "wispr_flow_api"
        assert "wf_secret_12345" not in str(data)


class TestTranscribeEndpoint:
    def test_transcribe_rejects_invalid_base64(self):
        with pytest.raises(HTTPException) as exc:
            transcribe_audio(
                dummy_request("/api/voice/transcribe"),
                TranscribeRequest(audio_base64="!!!not-valid-base64-at-all!!!"),
                dummy_user(),
            )
        assert exc.value.status_code == 422

    def test_transcribe_honest_503_when_no_stt_configured(self):
        b64 = base64.b64encode(b"RIFF\x24\x00\x00\x00WAVEfmt ").decode()
        with pytest.raises(HTTPException) as exc:
            transcribe_audio(
                dummy_request("/api/voice/transcribe"),
                TranscribeRequest(audio_base64=b64, language="hi-IN"),
                dummy_user(),
            )
        assert exc.value.status_code == 503
        assert exc.value.detail["code"] == "NO_SERVER_STT_CONFIGURED"

    def test_transcribe_uses_wispr_flow_api_when_configured(self, monkeypatch):
        monkeypatch.setenv("WISPR_FLOW_API_KEY", "wf_live_key")
        get_settings.cache_clear()

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "id": "uuid-1",
            "text": "I have had a headache for two days.",
            "detected_language": "en",
            "total_time": 180,
        }
        captured = {}

        def fake_post(url, headers=None, json=None, timeout=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return mock_resp

        monkeypatch.setattr("backend.api.routes_voice.httpx.post", fake_post)

        b64 = base64.b64encode(b"RIFF\x24\x00\x00\x00WAVEfmt ").decode()
        data = transcribe_audio(
            dummy_request("/api/voice/transcribe"),
            TranscribeRequest(
                audio_base64=b64,
                language="kn-IN",
                context_mode="symptom_intake",
                custom_terms=["Dolo 650"],
            ),
            dummy_user(),
        )
        assert data["provider"] == "wispr_flow_api"
        assert data["text"] == "I have had a headache for two days."
        assert captured["json"]["language"] == ["kn"]
        assert "Dolo 650" in captured["json"]["context"]["dictionary_context"]
        assert "Paracetamol" in captured["json"]["context"]["dictionary_context"]


class TestVoiceIntentRouting:
    SAMPLE_DOCTORS = [
        {
            "id": "doc-derm-1",
            "name": "Dr. Kavya Rao",
            "specialty": "Dermatologist",
            "category": "Dermatology",
            "fee": "₹400",
            "languages": ["English", "Kannada", "Hindi"],
            "available_slots": ["10:00 AM", "4:00 PM"],
            "online": True,
        },
        {
            "id": "doc-gp-1",
            "name": "Dr. Arjun Nair",
            "specialty": "General Physician",
            "category": "General",
            "fee": "Free",
            "languages": ["English", "Hindi"],
            "available_slots": ["11:00 AM", "5:00 PM"],
            "online": True,
        },
    ]

    SAMPLE_BOOKINGS = [
        {
            "id": "bk-101",
            "doctor_id": "doc-gp-1",
            "doctor_name": "Dr. Arjun Nair",
            "date": "Tue, 1 Dec",
            "time": "11:00 AM",
            "status": "confirmed",
        }
    ]

    def test_navigation_appointments(self):
        data = parse_voice_intent(
            dummy_request("/api/voice/intent"),
            IntentRequest(transcript="Show my upcoming appointments", language="en-IN"),
            dummy_user(),
        )
        assert data["intent"] == "NAVIGATE"
        assert data["target_route"] == "/telemedicine"

    def test_navigation_prescriptions_and_doctor_recommendations(self):
        for phrase in ["Show my prescriptions", "What did my doctor recommend?"]:
            data = parse_voice_intent(
                dummy_request("/api/voice/intent"),
                IntentRequest(transcript=phrase, language="en-IN"),
                dummy_user(),
            )
            assert data["intent"] == "NAVIGATE"
            assert data["target_route"] == "/medications"

    def test_booking_matches_real_dermatologist_and_requires_confirmation(self):
        data = parse_voice_intent(
            dummy_request("/api/voice/intent"),
            IntentRequest(
                transcript="I need to consult a dermatologist tomorrow",
                language="kn-IN",
                doctors_snapshot=self.SAMPLE_DOCTORS,
                bookings_snapshot=[],
            ),
            dummy_user(),
        )
        assert data["intent"] == "BOOK_APPOINTMENT"
        assert data["requires_confirmation"] is True
        assert data["proposed_booking"]["doctor_id"] == "doc-derm-1"
        assert data["proposed_booking"]["doctor_name"] == "Dr. Kavya Rao"

    def test_booking_never_fabricates_unavailable_specialist(self):
        data = parse_voice_intent(
            dummy_request("/api/voice/intent"),
            IntentRequest(
                transcript="Book an ophthalmologist tomorrow",
                language="en-IN",
                doctors_snapshot=self.SAMPLE_DOCTORS,
                bookings_snapshot=[],
            ),
            dummy_user(),
        )
        assert data["intent"] == "BOOK_APPOINTMENT"
        assert data["matched_doctors"] == []
        assert data["proposed_booking"] is None

    def test_reschedule_intent_extracts_new_time_and_requires_confirmation(self):
        data = parse_voice_intent(
            dummy_request("/api/voice/intent"),
            IntentRequest(
                transcript="I need to reschedule my appointment to 5 PM",
                language="en-IN",
                doctors_snapshot=self.SAMPLE_DOCTORS,
                bookings_snapshot=self.SAMPLE_BOOKINGS,
            ),
            dummy_user(),
        )
        assert data["intent"] == "RESCHEDULE_APPOINTMENT"
        assert data["requires_confirmation"] is True
        assert data["proposed_reschedule"]["booking_id"] == "bk-101"
        assert data["proposed_reschedule"]["new_time"] == "5:00 PM"

    def test_symptom_utterance_routes_to_symptom_intake(self):
        data = parse_voice_intent(
            dummy_request("/api/voice/intent"),
            IntentRequest(transcript="I have had fever and cough since yesterday", language="hi-IN"),
            dummy_user(),
        )
        assert data["intent"] == "SYMPTOM_INTAKE"
        assert data["target_route"] == "/symptoms"


class TestOnboardingAndSymptomIntake:
    def test_extract_onboarding_fields_with_confirmation_required(self):
        data = extract_onboarding(
            dummy_request("/api/voice/extract-onboarding"),
            OnboardingExtractRequest(
                transcript=(
                    "My name is Ramesh Kumar, 62 years old male, O positive, "
                    "I have diabetes and high BP, taking Metformin 500mg, "
                    "allergic to penicillin, emergency number 9876543210"
                ),
                language="en-IN",
            ),
            dummy_user(),
        )
        assert data["requires_confirmation"] is True
        ext = data["extracted"]
        assert ext["name"] == "Ramesh Kumar"
        assert ext["age"] == 62
        assert ext["gender"] == "Male"
        assert ext["blood_group"] == "O+"
        assert "Type 2 Diabetes" in ext["conditions"]
        assert "Hypertension (High BP)" in ext["conditions"]
        assert "Penicillin / Amoxicillin" in ext["allergies"]
        assert "Metformin 500mg" in ext["medication_names"]
        assert ext["emergency_phone"] == "+91 9876543210"
        assert "dob" in data["uncertain_fields"]

    def test_symptom_intake_extracts_duration_and_asks_followup_for_missing(self):
        data = structured_symptom_intake(
            dummy_request("/api/voice/symptom-intake"),
            SymptomIntakeRequest(
                transcript="I've been experiencing headaches for the past two days.",
                language="en-IN",
            ),
            dummy_user(),
        )
        assert data["requires_confirmation"] is True
        assert "NOT a medical diagnosis" in data["disclaimer"]
        assert data["structured_intake"]["duration"] == "two days"
        assert data["structured_intake"]["body_area"] == "Head"
        assert data["follow_up_question"] is not None
        assert data["red_flag_alert"]["triggered"] is False

    def test_symptom_intake_triggers_emergency_red_flag_for_chest_pain_breathlessness(self):
        data = structured_symptom_intake(
            dummy_request("/api/voice/symptom-intake"),
            SymptomIntakeRequest(
                transcript="I have severe chest pain and shortness of breath with sweating",
                language="en-IN",
            ),
            dummy_user(),
        )
        assert data["red_flag_alert"]["triggered"] is True
        assert data["red_flag_alert"]["emergency_number"] == "108"
        assert data["ready_for_confirmation"] is True

    def test_detect_red_flags_covers_hindi_and_kannada_cues(self):
        assert detect_red_flags("seene mein dard aur ghabrahat ho rahi hai")["triggered"] is True
        assert detect_red_flags("ede novu mattu usirata")["triggered"] is True
        assert detect_red_flags("mild runny nose since morning")["triggered"] is False


class TestConsultNotesAndReschedule:
    def test_consult_notes_always_marked_unverified_draft(self):
        data = draft_consultation_notes(
            dummy_request("/api/voice/consult-notes"),
            ConsultNotesRequest(
                dictation="Patient presents with 2 days of dry cough. Advised hydration and steam inhalation.",
                language="en-IN",
                patient_name="Asha",
            ),
            dummy_user(),
        )
        assert data["clinician_verified"] is False
        assert data["status"] == "draft_requires_clinician_verification"
        assert "clinician verification" in data["warning"].lower()

    def test_reschedule_rejects_other_users_booking(self, monkeypatch):
        monkeypatch.setenv("SUPABASE_URL", "https://test.supabase.co")
        monkeypatch.setenv("SUPABASE_SERVICE_KEY", "test_service")
        get_settings.cache_clear()

        mock_get = MagicMock()
        mock_get.status_code = 200
        mock_get.json.return_value = [
            {
                "id": "bk-99",
                "patient_id": "another-user",
                "doctor_id": "doc-1",
                "doctor_name": "Dr. A",
                "date": "Tue, 1 Dec",
                "time": "10:00 AM",
                "status": "confirmed",
            }
        ]
        monkeypatch.setattr("backend.api.routes_voice.httpx.get", lambda *a, **kw: mock_get)

        with pytest.raises(HTTPException) as exc:
            reschedule_booking(
                RescheduleRequest(booking_id="bk-99", new_date="Wed, 2 Dec", new_time="4:00 PM"),
                dummy_user(sub="user-123"),
            )
        assert exc.value.status_code == 403

    def test_reschedule_succeeds_for_owner_when_slot_free(self, monkeypatch):
        monkeypatch.setenv("SUPABASE_URL", "https://test.supabase.co")
        monkeypatch.setenv("SUPABASE_SERVICE_KEY", "test_service")
        get_settings.cache_clear()

        call_count = {"n": 0}

        def fake_get(*args, **kwargs):
            call_count["n"] += 1
            r = MagicMock()
            r.status_code = 200
            if call_count["n"] == 1:
                r.json.return_value = [
                    {
                        "id": "bk-100",
                        "patient_id": "user-123",
                        "doctor_id": "doc-1",
                        "doctor_name": "Dr. Kavya Rao",
                        "date": "Tue, 1 Dec",
                        "time": "10:00 AM",
                        "status": "confirmed",
                    }
                ]
            else:
                r.json.return_value = []
            return r

        mock_ok = MagicMock()
        mock_ok.status_code = 200

        monkeypatch.setattr("backend.api.routes_voice.httpx.get", fake_get)
        monkeypatch.setattr("backend.api.routes_voice.httpx.patch", lambda *a, **kw: mock_ok)
        monkeypatch.setattr("backend.api.routes_voice.httpx.post", lambda *a, **kw: mock_ok)

        data = reschedule_booking(
            RescheduleRequest(booking_id="bk-100", new_date="Wed, 2 Dec", new_time="4:00 PM"),
            dummy_user(sub="user-123"),
        )
        assert data["status"] == "rescheduled"
        assert data["date"] == "Wed, 2 Dec"
        assert data["time"] == "4:00 PM"
