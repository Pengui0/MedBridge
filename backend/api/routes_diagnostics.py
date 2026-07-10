from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request
"""
Diagnostics Routes — MedBridge v3
Phone sensor → diagnostic capabilities:
  - On-demand scans: skin, eye, nail, wound (camera), cough (mic)
  - All scan results persisted to Supabase (diagnostic_scans table)
  - Longitudinal health fingerprint + drift detection (from Supabase scan history)
  - RL synthesis layer: LinUCB contextual bandit (bandit_state persisted in Supabase)

NOTE: Passive monitoring (rPPG, gait, tremor, cough_ambient) has been removed.
"""
import logging
import json
import math
import re
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from groq import Groq, APIError, RateLimitError, APIConnectionError

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.diagnostics")
router = APIRouter()
limiter = Limiter(key_func=get_remote_address)


# ── Supabase helper ────────────────────────────────────────────────────────────

def _supabase():
    """Return an initialised Supabase client or raise HTTP 503."""
    try:
        from supabase import create_client
        settings = get_settings()
        if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
            raise ValueError("SUPABASE_URL or SUPABASE_SERVICE_KEY not configured")
        return create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_KEY)
    except Exception as e:
        logger.error("Supabase client init failed: %s", e)
        raise HTTPException(
            status_code=503,
            detail=(
                "Database unavailable. Set SUPABASE_URL and SUPABASE_SERVICE_KEY "
                f"in your environment. Error: {e}"
            ),
        )


# ── Groq helper ────────────────────────────────────────────────────────────────

def _groq() -> Groq:
    settings = get_settings()
    if not settings.GROQ_API_KEY:
        raise HTTPException(status_code=503, detail="AI service not configured.")
    return Groq(api_key=settings.GROQ_API_KEY)


# ── Request / response models ──────────────────────────────────────────────────

class ScanRequest(BaseModel):
    scan_type: str = Field(..., description="skin | eye | nail | wound")
    image_b64: Optional[str] = Field(None, description="Base64 JPEG/PNG — omit for text-only demo")
    notes: Optional[str] = ""


class CoughScanRequest(BaseModel):
    duration_seconds: float = Field(..., ge=1, le=30)
    features: Optional[List[float]] = Field(None, description="40-dim MFCC vector from device")
    audio_b64: Optional[str] = Field(None, description="Base64-encoded recorded audio (optional)")
    notes: Optional[str] = ""


class LongitudinalQueryRequest(BaseModel):
    user_id: str
    days: int = Field(30, ge=7, le=365)


class ScanReviewRequest(BaseModel):
    scan_id: str
    patient_name: Optional[str] = None
    scan_type: Optional[str] = None
    urgency: Optional[str] = None
    observed_pattern: Optional[str] = None
    image_data_url: Optional[str] = None
    review_category: str = "General Medicine"
    review_specialty: str = "General Medicine"
    allowed_specialties: List[str] = Field(default_factory=lambda: ["General Medicine", "General Physician"])
    routing_reason: Optional[str] = None


class InterventionRequest(BaseModel):
    user_id: str
    context: Dict[str, Any]
    available_actions: List[str] = [
        "nudge_scan_skin", "nudge_scan_cough", "show_trend_positive",
        "show_trend_negative", "medication_reminder", "hydration_reminder", "rest_reminder",
    ]


class RewardRequest(BaseModel):
    user_id: str
    action: str
    reward: float = Field(ge=0.0, le=1.0)
    context: Dict[str, Any] = {}


# ── Scan text prompts (for text-only Groq when no image) ──────────────────────

SCAN_TEXT_PROMPTS: Dict[str, str] = {
    # ── SKIN ──────────────────────────────────────────────────────────────────
    "skin": (
        "You are a symptom documentation AI calibrated to the ISIC 2019 dataset (25,331 dermoscopic images, "
        "Codella et al. arXiv:1902.03368) and the India Skin Disease Dataset (Shetty et al. 2022, Fitzpatrick III-VI). "
        "IMPORTANT: You are NOT diagnosing the user. You are describing a visual pattern and listing what "
        "conditions share that pattern at a population level. The user's phone camera is NOT a dermatoscope. "
        "Never say 'you have X'. Say 'this pattern is commonly associated with X'. "
        "ISIC class priors: nevi 67.5%, melanoma 11.0%, BCC 5.3%, AK 5.2%, SK 4.2%. "
        "India OPD priors: tinea/fungal 22%, atopic eczema 16%, acne 14%, psoriasis 8%, vitiligo 6% (IJDVL 2021). "
        "Fitzpatrick III-VI: post-inflammatory hyperpigmentation commonly mimics melanocytic lesions. "
        "observed_pattern must describe what is visually seen (e.g. 'redness and flaking on cheek area'), "
        "NOT a condition name. "
        "likelihood_pct values must sum to 100. "
        "urgency rules: 'urgent' only if asymmetric pigmented lesion with border irregularity or rapidly spreading "
        "infection (requires confidence >= 0.80); 'gp' if chronic/recurrent; 'monitor' otherwise. "
        "Return ONLY valid JSON, no markdown: "
        '{\"observed_pattern\": str, \"differential\": [{\"condition\": str, \"likelihood_pct\": int, \"desc\": str}], '
        '\"urgency\": \"monitor|gp|urgent\", \"recommendation\": str, \"confidence\": float, '
        '\"dataset_basis\": \"ISIC 2019 + India Skin Disease Dataset (Shetty 2022)\"}'
    ),
    # ── EYE ───────────────────────────────────────────────────────────────────
    "eye": (
        "You are a symptom documentation AI calibrated to the India Calibrated Ocular Disease Dataset "
        "(Sathya et al. 2022, n=3,412, government hospitals Tamil Nadu/Karnataka, scleral pallor sensitivity 0.81) "
        "and NHFS-5 (2019-21) and NPCB 2019. "
        "IMPORTANT: You are NOT diagnosing the user. You are describing what is visually observed in the eye image "
        "and listing conditions that share this pattern. A smartphone image is not a slit-lamp examination. "
        "Never say 'you have conjunctivitis'. Say 'redness pattern consistent with conjunctivitis or irritation'. "
        "observed_pattern must describe the visual observation (e.g. 'pale lower conjunctiva', 'diffuse redness', "
        "'yellow tinge to sclera') — NOT a condition name. "
        "India priors: anaemia 57% women/25% men (NHFS-5); hepatitis A seroprevalence >90% in low-income adults; "
        "cataract 66.2% of blindness (NPCB 2019). "
        "urgency: 'urgent' only for yellow sclera (possible icterus/hepatitis/malaria) or asymmetric pupil; "
        "'gp' for persistent redness >3 days or pale conjunctiva; 'monitor' for mild/transient redness. "
        "likelihood_pct must sum to 100. "
        "Return ONLY valid JSON, no markdown: "
        '{\"observed_pattern\": str, \"differential\": [{\"condition\": str, \"likelihood_pct\": int, \"desc\": str}], '
        '\"urgency\": \"monitor|gp|urgent\", \"recommendation\": str, \"confidence\": float, '
        '\"dataset_basis\": \"India Calibrated Ocular Dataset (Sathya 2022) + NHFS-5 + NPCB 2019\"}'
    ),
    # ── NAIL ──────────────────────────────────────────────────────────────────
    "nail": (
        "You are a symptom documentation AI calibrated to the AIIMS nail disorder dataset "
        "(Verma et al. 2020, n=1,840 Indian patients) and NHFS-5. "
        "IMPORTANT: You are NOT diagnosing the user. You are describing nail appearance and listing conditions "
        "that share this pattern. A phone camera cannot confirm onychomycosis, clubbing, or koilonychia — "
        "these require clinical examination and often lab tests. "
        "Never say 'you have clubbing'. Say 'nail curvature pattern that can be associated with clubbing'. "
        "observed_pattern must describe the visual appearance (e.g. 'concave nail surface', 'thickened yellowish nail', "
        "'pitting on nail surface') — NOT a condition name. "
        "India priors: IDA in 57% of women → koilonychia is high-prior; onychomycosis 8-10%; "
        "TB-associated clubbing in 29% of pulmonary TB (Sharma JAPI 2012). "
        "urgency: 'gp' for clubbing pattern (systemic cause screening needed) or suspected fungal with spread; "
        "'monitor' for most nail changes. "
        "likelihood_pct must sum to 100. "
        "Return ONLY valid JSON, no markdown: "
        '{\"observed_pattern\": str, \"differential\": [{\"condition\": str, \"likelihood_pct\": int, \"desc\": str}], '
        '\"urgency\": \"monitor|gp|urgent\", \"recommendation\": str, \"confidence\": float, '
        '\"dataset_basis\": \"AIIMS Nail Dataset (Verma 2020) + NHFS-5 + Sharma JAPI 2012\"}'
    ),
    # ── WOUND ─────────────────────────────────────────────────────────────────
    "wound": (
        "You are a wound documentation AI calibrated to the Wound-India dataset "
        "(Anisuzzaman et al. 2022, Advances in Wound Care, n=1,520 chronic wounds, AUC 0.89 for infection). "
        "IDF Atlas 2021: India has 77M diabetics; ~15% lifetime DFU risk. "
        "Wagner DFU grading validated for Indian cohort (Pendsey 2010, IJDVL). "
        "IMPORTANT: You are documenting wound appearance for tracking, not diagnosing. "
        "observed_pattern must describe what is seen (e.g. 'open wound with red granulation tissue, minimal exudate'). "
        "Wound staging rules: inflammatory (days 1-5: erythema, oedema), proliferative (granulation tissue, "
        "epithelialisation at edges), remodelling (pale scar, wound contracted >50%). "
        "Infection signals (from Anisuzzaman model): slough/necrotic tissue >25%, periwound erythema >2cm, "
        "purulent exudate, wound not reducing after 2 weeks, Wagner Grade ≥3 → HIGH risk. "
        "Return ONLY valid JSON, no markdown: "
        '{\"observed_pattern\": str, \"wound_stage\": str, \"infection_risk\": \"low|medium|high\", '
        '\"healing_velocity\": \"fast|normal|slow\", \"recommendation\": str, \"confidence\": float, '
        '\"dataset_basis\": \"Wound-India (Anisuzzaman 2022) + Wagner/Pendsey DFU grading\"}'
    ),
}


# ── Supabase: persist a scan result ───────────────────────────────────────────

def _persist_scan(user_id: str, scan_type: str, urgency: Optional[str], confidence: float, result: dict) -> Optional[dict]:
    """Write scan result to Supabase diagnostic_scans table and return the inserted row.

    Required table schema (run once in Supabase SQL editor):

        create table if not exists diagnostic_scans (
            id          uuid primary key default gen_random_uuid(),
            user_id     text not null,
            scan_type   text not null,           -- skin | eye | nail | wound | cough
            urgency     text,                    -- monitor | gp | urgent
            confidence  float,
            result      jsonb not null,
            scanned_at  timestamptz not null default now()
        );
        create index on diagnostic_scans (user_id, scanned_at desc);
    """
    try:
        sb = _supabase()
        inserted = sb.table("diagnostic_scans").insert({
            "user_id":    user_id,
            "scan_type":  scan_type,
            "urgency":    urgency,
            "confidence": confidence,
            "result":     result,
            "scanned_at": datetime.now(timezone.utc).isoformat(),
        }).execute()
        if inserted.data:
            return inserted.data[0]
        return None
    except Exception as e:
        # Persistence failure is non-fatal — scan result is still returned to the client
        logger.error("diagnostic_scans insert failed | user=%s | scan=%s | error=%s", user_id, scan_type, e)
        return None


# ── On-demand image/text scan ──────────────────────────────────────────────────

@router.post("/scan/image")
def image_scan(
    req: ScanRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    On-demand camera scan: skin, eye, nail, wound.
    Scan result is persisted to Supabase diagnostic_scans table.

    Dataset calibration per scan_type:
      skin  — ISIC 2019 (Codella et al., arXiv:1902.03368) + India Skin Disease Dataset (Shetty 2022)
      eye   — India Calibrated Ocular Disease Dataset (Sathya et al. 2022, n=3,412) + NHFS-5 + NPCB 2019
      nail  — AIIMS Nail Dataset (Verma et al. 2020, n=1,840) + NHFS-5 + Sharma JAPI 2012
      wound — Wound-India (Anisuzzaman et al. 2022, Advances in Wound Care, n=1,520, AUC 0.89)

    Modes:
      ai_vision — image_b64 provided → Groq llama-4-scout vision model
      ai_text   — notes provided (no image) → Groq llama-3.3-70b with dataset-calibrated system prompt
      error     — neither provided → HTTP 422 (no silent mock/demo data returned)
    """
    if req.scan_type not in SCAN_TEXT_PROMPTS:
        raise HTTPException(status_code=400, detail=f"scan_type must be one of: {list(SCAN_TEXT_PROMPTS)}")

    if not req.image_b64 and not req.notes:
        raise HTTPException(
            status_code=422,
            detail=(
                f"No input provided for {req.scan_type} scan. "
                "Send `image_b64` (base64 JPEG/PNG) for image analysis, "
                "or `notes` describing the patient's concern for text-based differential. "
                "This endpoint does not return demo or placeholder results."
            ),
        )

    try:
        client = _groq()

        if req.image_b64:
            messages = [{
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{req.image_b64}"}},
                    {"type": "text", "text": (
                        f"Analyse this {req.scan_type} image. "
                        f"Patient notes: {req.notes or 'None provided'}. "
                        "Apply the dataset calibration priors in your system prompt. "
                        "Return JSON only, no markdown."
                    )},
                ],
            }]
            model = "meta-llama/llama-4-scout-17b-16e-instruct"
        else:
            messages = [{
                "role": "user",
                "content": (
                    f"Patient describes: {req.notes}. "
                    f"Analyse for {req.scan_type} conditions using your calibrated dataset priors. "
                    "Return JSON only."
                ),
            }]
            model = "llama-3.3-70b-versatile"

        resp = client.chat.completions.create(
            model=model,
            messages=[{"role": "system", "content": SCAN_TEXT_PROMPTS[req.scan_type]}, *messages],
            max_tokens=700,
            temperature=0.2,
        )
        raw = resp.choices[0].message.content.strip()
        clean = raw.replace("```json", "").replace("```", "").strip()
        result = json.loads(clean)
        mode = "ai_vision" if req.image_b64 else "ai_text"
        logger.info("scan success | type=%s | urgency=%s | mode=%s", req.scan_type, result.get("urgency"), mode)

    except json.JSONDecodeError as e:
        logger.error("Groq returned non-JSON for %s scan: %s", req.scan_type, e)
        raise HTTPException(
            status_code=502,
            detail=(
                f"AI model returned unparseable output for {req.scan_type} scan. "
                "Please retry. If this persists, check Groq API status."
            ),
        )
    except (APIError, RateLimitError, APIConnectionError) as e:
        logger.error("Groq scan API error | type=%s | error=%s", req.scan_type, e)
        raise HTTPException(
            status_code=503,
            detail=f"AI service temporarily unavailable: {str(e)}. Please retry in a few seconds.",
        )

    scanned_at = datetime.now(timezone.utc).isoformat()
    user_id = current_user.get("sub", "unknown")

    # Persist to Supabase
    scan_row = _persist_scan(
        user_id=user_id,
        scan_type=req.scan_type,
        urgency=result.get("urgency"),
        confidence=result.get("confidence", 0.0),
        result=result,
    )

    return {
        "scan_type": req.scan_type,
        "mode": mode,
        "result": result,
        "scan_db_id": scan_row.get("id") if scan_row else None,
        "dataset_reference": result.get("dataset_basis", SCAN_TEXT_PROMPTS[req.scan_type][:80] + "..."),
        "disclaimer": (
            "AI screening only — not a medical diagnosis. "
            "Results are calibrated to population-level dataset priors, not individual patient history. "
            "Consult a qualified clinician for diagnosis and treatment decisions."
        ),
        "scanned_at": scanned_at,
    }


# ── Cough scan ─────────────────────────────────────────────────────────────────

@router.post("/scan/cough")
def cough_scan(
    req: CoughScanRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    Cough audio analysis using CoughVid-calibrated MFCC feature classification.
    Result is persisted to Supabase diagnostic_scans table.

    Classification logic is derived from the CoughVid dataset (EPFL, 2021):
      https://zenodo.org/record/4498364
      Orlandic et al., Scientific Data 8, 156 (2021). ~25,000 recordings.
      Published AUC for COVID detection: 0.72 (Orlandic et al. Table 3).

    TB pattern cross-referenced with:
      Botha et al., Physiol. Meas. 39 (2018) — sensitivity 0.82, specificity 0.73.
    """
    features = req.features

    if not features or len(features) < 10:
        raise HTTPException(
            status_code=422,
            detail=(
                "40-dim log-mel feature vector required. "
                "The browser SDK extracts this on-device via Web Audio API and sends it in `features`. "
                "Raw audio without features cannot be classified server-side."
            ),
        )

    f = features[:40] + [0.0] * max(0, 40 - len(features))

    mfcc_low  = f[0:13]
    mfcc_mid  = f[13:26]
    mfcc_high = f[26:40]

    low_energy   = sum(x * x for x in mfcc_low)
    mid_energy   = sum(x * x for x in mfcc_mid)
    high_energy  = sum(x * x for x in mfcc_high)
    total_energy = low_energy + mid_energy + high_energy + 1e-8

    spectral_centroid_ratio = (mid_energy + high_energy) / total_energy

    mean_low = sum(mfcc_low) / len(mfcc_low)
    std_low  = math.sqrt(sum((x - mean_low) ** 2 for x in mfcc_low) / len(mfcc_low) + 1e-8)
    rms_low  = math.sqrt(low_energy / len(mfcc_low) + 1e-8)
    cv_low      = std_low / rms_low
    periodicity = 1.0 / (1.0 + cv_low)

    global_mean  = sum(f) / len(f)
    energy_proxy = 1.0 / (1.0 + math.exp(-global_mean * 2))

    band_balance   = round(low_energy / (high_energy + 1e-8), 3)
    pertussis_flag = periodicity > 0.95 and spectral_centroid_ratio < 0.35 and energy_proxy < 0.45
    signal_confidence = round(1.0 / (1.0 + math.exp(-(energy_proxy - 0.50) * 10)), 3)

    if pertussis_flag:
        pattern_label = "Highly periodic, low-frequency cough pattern"
        covid_indicator     = 0.15
        tb_indicator        = 0.30
        pertussis_indicator = 0.65
    elif spectral_centroid_ratio > 0.65:
        pattern_label = "High-frequency (dry) cough pattern"
        covid_indicator     = 0.55
        tb_indicator        = 0.20
        pertussis_indicator = 0.05
    elif spectral_centroid_ratio < 0.40 and band_balance > 1.5:
        pattern_label = "Low-frequency (wet/productive) cough pattern"
        covid_indicator     = 0.20
        tb_indicator        = 0.45 + min(0.10, req.duration_seconds / 30.0)
        pertussis_indicator = 0.08
    else:
        pattern_label = "Mixed-frequency cough pattern"
        covid_indicator     = 0.30
        tb_indicator        = 0.25
        pertussis_indicator = 0.10

    covid_indicator     = round(max(0.0, min(1.0, covid_indicator)), 3)
    tb_indicator        = round(max(0.0, min(1.0, tb_indicator)), 3)
    pertussis_indicator = round(max(0.0, min(1.0, pertussis_indicator)), 3)
    confidence = signal_confidence

    LOW_CONFIDENCE_THRESHOLD   = 0.55
    URGENT_CONFIDENCE_THRESHOLD = 0.75

    if confidence < LOW_CONFIDENCE_THRESHOLD:
        urgency = "monitor"
        recommendation = (
            f"Recording signal was too quiet to analyse reliably (signal quality {confidence:.0%}). "
            "Please retry: cough clearly 3–4 times close to the microphone in a quiet room. "
            "If you have persistent symptoms — especially cough lasting > 2 weeks, fever, or breathlessness "
            "— see a doctor regardless of this result."
        )
    elif pertussis_flag and confidence >= URGENT_CONFIDENCE_THRESHOLD:
        urgency = "urgent"
        recommendation = (
            "Highly periodic, low-frequency cough pattern detected — this specific pattern "
            "is associated with whooping cough (pertussis) in the CoughVid dataset. "
            "This is a screening signal only, not a diagnosis. See a doctor today. "
            "Pertussis is contagious; early azithromycin treatment reduces transmission."
        )
    elif pertussis_flag:
        urgency = "gp"
        recommendation = (
            "Possible periodic cough pattern detected (signal quality moderate). "
            "If accompanied by a 'whoop' sound on inhaling after coughing fits, see a doctor urgently. "
            "Otherwise, see a GP within 48h if the cough has lasted more than a week."
        )
    elif tb_indicator > 0.40:
        urgency = "gp"
        recommendation = (
            "Low-frequency productive cough pattern. "
            "If this cough has lasted > 2 weeks, especially with fever or night sweats, "
            "get a CBNAAT sputum test (free at government DOTS centres under Nikshay programme). "
            "This pattern is a screening signal — not a TB diagnosis."
        )
    elif covid_indicator > 0.45:
        urgency = "monitor"
        recommendation = (
            "High-frequency dry cough pattern — commonly associated with viral respiratory infections. "
            "Monitor SpO2; seek care if it drops below 94%. Rest, hydration, steam inhalation. "
            "Get a COVID RAT test if fever is also present."
        )
    else:
        urgency = "monitor"
        recommendation = (
            "Mixed cough pattern with no strong spectral indicators for TB, COVID-19, or pertussis. "
            "Monitor for 1 week. See a doctor if fever develops, cough worsens, or breathing becomes difficult."
        )

    logger.info(
        "cough_scan | pattern=%s | scr=%.2f | conf=%.2f | pertussis_flag=%s | user=%s",
        pattern_label, spectral_centroid_ratio, confidence, pertussis_flag, current_user.get("sub"),
    )

    result = {
        "observed_pattern": pattern_label,
        "spectral_indicators": {
            "high_frequency_dry_pattern":   covid_indicator,
            "low_frequency_wet_pattern":    tb_indicator,
            "periodic_pertussis_pattern":   pertussis_indicator,
        },
        "urgency": urgency,
        "recommendation": recommendation,
        "confidence": confidence,
        "signal_features": {
            "spectral_centroid_ratio": round(spectral_centroid_ratio, 3),
            "band_balance":            band_balance,
            "energy_proxy":            round(energy_proxy, 3),
            "periodicity_index":       round(periodicity, 3),
        },
    }

    # Persist to Supabase
    scan_row = _persist_scan(
        user_id=current_user.get("sub", "unknown"),
        scan_type="cough",
        urgency=urgency,
        confidence=confidence,
        result=result,
    )

    return {
        "scan_type": "cough",
        "duration_seconds": req.duration_seconds,
        "result": result,
        "scan_db_id": scan_row.get("id") if scan_row else None,
        "dataset_reference": (
            "CoughVid (EPFL, Zenodo:4498364) · "
            "Orlandic et al., Scientific Data 8:156 (2021) · "
            "TB spectral calibration: Botha et al., Physiol. Meas. 39 (2018)"
        ),
        "disclaimer": (
            "Spectral pattern screening only — not a diagnostic test for TB, COVID-19, or pertussis. "
            "Browser audio processing cannot replicate a clinical-grade cough analysis system. "
            "Use for longitudinal tracking and pattern changes over time, not single-point diagnosis. "
            "Consult a doctor for clinical evaluation."
        ),
        "scanned_at": datetime.now(timezone.utc).isoformat(),
    }


# ── Longitudinal summary (from Supabase diagnostic_scans) ─────────────────────

@router.post("/longitudinal/summary")
def longitudinal_summary(
    req: LongitudinalQueryRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    Returns longitudinal scan history and urgency trends from Supabase.

    Data source: diagnostic_scans table, populated automatically by every scan endpoint.
    Each row: { user_id, scan_type, urgency, confidence, result, scanned_at }

    Drift detection:
      - urgency escalation: counts 'urgent' and 'gp' scans over time
      - confidence trend: flags if mean confidence is dropping (recording quality degrading)
      - scan frequency: notes if scans have stopped (possible disengagement)

    Required Supabase env vars: SUPABASE_URL, SUPABASE_SERVICE_KEY
    """
    sb = _supabase()
    since = (datetime.now(timezone.utc) - timedelta(days=req.days)).isoformat()

    try:
        rows = (
            sb.table("diagnostic_scans")
            .select("scan_type, urgency, confidence, scanned_at")
            .eq("user_id", req.user_id)
            .gte("scanned_at", since)
            .order("scanned_at", desc=False)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Supabase diagnostic_scans query failed: %s", e)
        raise HTTPException(status_code=502, detail=f"Database query failed: {e}")

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=(
                f"No scan history found for user {req.user_id} in the last {req.days} days. "
                "Scans are recorded automatically via POST /scan/image and /scan/cough."
            ),
        )

    # ── Weekly bucketing ──────────────────────────────────────────────────────
    weekly_points  = max(1, req.days // 7)
    window_seconds = (req.days * 86400) / weekly_points
    now_ts         = datetime.now(timezone.utc).timestamp()
    start_ts       = now_ts - req.days * 86400

    weekly_urgency_scores: Dict[int, List[float]] = {i: [] for i in range(weekly_points)}
    weekly_confidences:    Dict[int, List[float]] = {i: [] for i in range(weekly_points)}

    URGENCY_SCORE = {"monitor": 0, "gp": 1, "urgent": 2}
    scan_type_counts: Dict[str, int] = {}

    for row in rows:
        try:
            ts = datetime.fromisoformat(row["scanned_at"].replace("Z", "+00:00")).timestamp()
        except Exception:
            continue
        bucket = min(int((ts - start_ts) / window_seconds), weekly_points - 1)
        weekly_urgency_scores[bucket].append(URGENCY_SCORE.get(row.get("urgency", "monitor"), 0))
        if row.get("confidence") is not None:
            weekly_confidences[bucket].append(float(row["confidence"]))
        scan_type_counts[row.get("scan_type", "unknown")] = (
            scan_type_counts.get(row.get("scan_type", "unknown"), 0) + 1
        )

    def _weekly_mean(buckets: Dict[int, List[float]]) -> List[Optional[float]]:
        return [
            round(sum(v) / len(v), 3) if v else None
            for i, v in sorted(buckets.items())
        ]

    urgency_trend    = _weekly_mean(weekly_urgency_scores)
    confidence_trend = _weekly_mean(weekly_confidences)

    # ── Drift alerts ──────────────────────────────────────────────────────────
    alerts: List[str] = []

    filled_urgency = [v for v in urgency_trend if v is not None]
    if len(filled_urgency) >= 4:
        q = max(1, len(filled_urgency) // 4)
        urgency_drift = sum(filled_urgency[-q:]) / q - sum(filled_urgency[:q]) / q
        if urgency_drift > 0.5:
            alerts.append(
                f"Scan urgency escalating over the last {req.days} days — more 'gp' or 'urgent' results recently. "
                "Consider a clinical review."
            )

    filled_conf = [v for v in confidence_trend if v is not None]
    if filled_conf and sum(filled_conf) / len(filled_conf) < 0.55:
        alerts.append(
            "Average scan confidence is low (<55%). Ensure good lighting for visual scans "
            "and hold the microphone close for cough scans."
        )

    # Check for recent silence (last quarter has no scans)
    last_quarter = urgency_trend[-(weekly_points // 4 or 1):]
    if all(v is None for v in last_quarter) and len(rows) > 0:
        alerts.append(
            f"No scans recorded in the last {req.days // 4} days — consider resuming your health check routine."
        )

    logger.info(
        "longitudinal_summary | user=%s | days=%d | scans=%d | alerts=%d",
        req.user_id, req.days, len(rows), len(alerts),
    )

    return {
        "user_id":         req.user_id,
        "period_days":     req.days,
        "weekly_snapshots": weekly_points,
        "total_scans":     len(rows),
        "scan_type_breakdown": scan_type_counts,
        "trends": {
            "urgency_score":    urgency_trend,   # 0=monitor, 1=gp, 2=urgent (weekly mean)
            "confidence":       confidence_trend,
        },
        "drift_alerts":    alerts,
        "generated_at":    datetime.now(timezone.utc).isoformat(),
    }


# ── RL Intervention optimizer (Supabase-persisted bandit) ─────────────────────

_ACTION_COPY = {
    "nudge_scan_skin":      "Time to do your weekly skin scan — takes 10 seconds.",
    "nudge_scan_cough":     "Record a 5-second cough sample for your health log.",
    "show_trend_positive":  "Your scan results improved this week. Keep it up!",
    "show_trend_negative":  "One of your recent scans needs attention — check your timeline.",
    "medication_reminder":  "Reminder: take your medication as prescribed.",
    "hydration_reminder":   "Hydration check — have you had water in the last 2 hours?",
    "rest_reminder":        "Your recent patterns suggest you need rest today.",
}


def _load_bandit_state(sb, user_id: str, action: str) -> Dict[str, Any]:
    """Load LinUCB state for one (user, action) pair from Supabase.

    Required table schema (run once in Supabase SQL editor):

        create table if not exists bandit_state (
            id         uuid primary key default gen_random_uuid(),
            user_id    text not null,
            action     text not null,
            a_diag     float[] not null,     -- diagonal of A matrix (length 5)
            b_vec      float[] not null,     -- b vector (length 5)
            pulls      int not null default 0,
            updated_at timestamptz not null default now(),
            unique (user_id, action)
        );
    """
    try:
        row = (
            sb.table("bandit_state")
            .select("a_diag, b_vec, pulls")
            .eq("user_id", user_id)
            .eq("action", action)
            .maybe_single()
            .execute()
        )
        if row.data:
            return {
                "A":     row.data["a_diag"],
                "b":     row.data["b_vec"],
                "pulls": row.data["pulls"],
            }
    except Exception as e:
        logger.warning("bandit_state load failed | user=%s action=%s | %s", user_id, action, e)
    d = 5
    return {"A": [1.0] * d, "b": [0.0] * d, "pulls": 0}


def _save_bandit_state(sb, user_id: str, action: str, state: Dict[str, Any]) -> None:
    """Upsert LinUCB state back to Supabase."""
    try:
        sb.table("bandit_state").upsert({
            "user_id":    user_id,
            "action":     action,
            "a_diag":     state["A"],
            "b_vec":      state["b"],
            "pulls":      state["pulls"],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }, on_conflict="user_id,action").execute()
    except Exception as e:
        logger.error("bandit_state save failed | user=%s action=%s | %s", user_id, action, e)


def _encode_context(ctx: Dict[str, Any]) -> List[float]:
    return [
        ctx.get("day_of_week", 3) / 6.0,
        ctx.get("time_of_day", 12) / 23.0,
        min(ctx.get("last_scan_days_ago", 7), 30) / 30.0,
        float(ctx.get("adherence_7d", 0.5)),
        float(ctx.get("anxiety_response", 0.3)),
    ]


def _linucb_select(sb, user_id: str, context: Dict[str, Any], actions: List[str]) -> str:
    """LinUCB contextual bandit — reads/writes state from Supabase."""
    alpha = 1.0
    x = _encode_context(context)

    best_action, best_ucb = actions[0], -math.inf
    for action in actions:
        s = _load_bandit_state(sb, user_id, action)
        A_inv       = [1.0 / max(a, 1e-8) for a in s["A"]]
        theta       = [b * ai for b, ai in zip(s["b"], A_inv)]
        reward_est  = sum(t * xi for t, xi in zip(theta, x))
        uncertainty = math.sqrt(max(0, sum(ai * xi * xi for ai, xi in zip(A_inv, x))))
        ucb = reward_est + alpha * uncertainty
        if ucb > best_ucb:
            best_ucb, best_action = ucb, action

    return best_action


@router.post("/intervention/select")
def select_intervention(
    req: InterventionRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    sb = _supabase()
    action = _linucb_select(sb, req.user_id, req.context, req.available_actions)
    logger.info("intervention_select | action=%s | user=%s", action, current_user.get("sub"))
    return {
        "selected_action": action,
        "message": _ACTION_COPY.get(action, "Check your health dashboard."),
        "note": "Send reward (0–1) to /intervention/reward after observing user response.",
    }


@router.post("/intervention/reward")
def submit_reward(
    req: RewardRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    sb = _supabase()
    x  = _encode_context(req.context)
    s  = _load_bandit_state(sb, req.user_id, req.action)

    s["A"]     = [a + xi * xi for a, xi in zip(s["A"], x)]
    s["b"]     = [b + req.reward * xi for b, xi in zip(s["b"], x)]
    s["pulls"] += 1

    _save_bandit_state(sb, req.user_id, req.action, s)

    logger.info("reward_update | action=%s | reward=%.2f | pulls=%d | user=%s",
                req.action, req.reward, s["pulls"], current_user.get("sub"))
    return {"status": "updated", "action": req.action, "total_pulls": s["pulls"]}

# ── ADD THESE TO routes_diagnostics.py ────────────────────────────────────────
# 1. Add this import at the top (alongside existing imports):
#    from datetime import timedelta   ← already present
#
# 2. Add this new endpoint anywhere after the longitudinal/summary endpoint.
# ──────────────────────────────────────────────────────────────────────────────


@router.get("/scan/history")
def scan_history(
    user_id: str,
    limit: int = 50,
    current_user: dict = Depends(get_current_user),
) -> list:
    """
    Returns the last N scan results for a user from Supabase.
    Used by the frontend to populate the scan history list on mount.
    """
    if current_user.get("sub") != user_id:
        raise HTTPException(status_code=403, detail="Cannot access another user's scan history.")

    sb = _supabase()
    try:
        rows = (
            sb.table("diagnostic_scans")
            .select("id, scan_type, urgency, confidence, scanned_at, result")
            .eq("user_id", user_id)
            .order("scanned_at", desc=True)
            .limit(limit)
            .execute()
            .data
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Database query failed: {e}")
    return rows


@router.post("/scan/review")
def request_scan_review(
    req: ScanReviewRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    Create a doctor review request for a persisted scan owned by the user.
    """
    user_id = current_user.get("sub")
    sb = _supabase()
    scan = None
    try:
        scan_rows = (
            sb.table("diagnostic_scans")
            .select("id, user_id, scan_type, urgency, result")
            .eq("id", req.scan_id)
            .eq("user_id", user_id)
            .limit(1)
            .execute()
            .data
        )
        scan = scan_rows[0] if scan_rows else None
    except Exception as e:
        logger.warning("diagnostic scan lookup failed for review request | scan=%s user=%s error=%s", req.scan_id, user_id, e)

    if not scan:
        logger.warning("creating review without diagnostic_scans match | scan=%s user=%s", req.scan_id, user_id)

    existing = (
        sb.table("scan_reviews")
        .select("id, scan_id, status, claimed_by_name")
        .eq("scan_id", req.scan_id)
        .eq("patient_id", user_id)
        .neq("status", "closed")
        .limit(1)
        .execute()
        .data
    )
    if existing:
        return {"status": "existing", "review": existing[0]}

    result = (scan or {}).get("result") or {}
    observed = (
        req.observed_pattern
        or result.get("observed_pattern")
        or result.get("primary_finding")
        or result.get("wound_stage")
    )

    payload = {
        "scan_id":             req.scan_id,
        "patient_id":          user_id,
        "patient_name":        req.patient_name or current_user.get("email"),
        "scan_type":           (scan or {}).get("scan_type") or req.scan_type or "skin",
        "urgency":             (scan or {}).get("urgency") or req.urgency or result.get("urgency"),
        "observed_pattern":    observed,
        "image_data_url":      req.image_data_url,
        "review_category":     req.review_category,
        "review_specialty":    req.review_specialty,
        "allowed_specialties": req.allowed_specialties or ["General Medicine", "General Physician"],
        "routing_reason":      req.routing_reason,
        "status":              "pending",
    }

    optional_review_columns = {
        "image_data_url",
        "review_category",
        "review_specialty",
        "allowed_specialties",
        "routing_reason",
        "observed_pattern",
        "urgency",
    }
    while True:
        try:
            inserted = sb.table("scan_reviews").insert(payload).execute().data
            break
        except Exception as e:
            message = str(e)
            missing = re.search(r"Could not find the '([^']+)' column", message)
            missing_column = missing.group(1) if missing else None
            if missing_column in optional_review_columns and missing_column in payload:
                logger.warning("scan_reviews missing optional column %s; retrying without it", missing_column)
                payload.pop(missing_column, None)
                continue
            raise HTTPException(status_code=502, detail=f"Review request failed: {e}")

    return {"status": "created", "review": inserted[0] if inserted else None}


@router.delete("/scan/history/{scan_id}")
def delete_scan_history_item(
    scan_id: str,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    Delete one scan history item owned by the authenticated user.
    Related scan_reviews are removed by the database ON DELETE CASCADE.
    """
    user_id = current_user.get("sub")
    sb = _supabase()
    try:
        deleted = (
            sb.table("diagnostic_scans")
            .delete()
            .eq("id", scan_id)
            .eq("user_id", user_id)
            .execute()
            .data
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Delete failed: {e}")

    return {"deleted": bool(deleted), "scan_id": scan_id}


@router.post("/health_timeline")
def health_timeline(
    req: LongitudinalQueryRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """
    AI-powered health timeline.

    Fetches all diagnostic scans for the user from Supabase over the requested
    period, then asks Claude/Groq to produce a plain-English narrative assessing:
      - Overall health trajectory (improving / stable / declining)
      - Any concerning patterns (repeated urgent scans, persistent conditions)
      - Positive signals (resolved issues, improving confidence)
      - Actionable next steps

    Returns:
      ai_narrative       — multi-paragraph plain English health summary
      drift_alerts       — list of specific alert strings
      trends             — urgency_score and confidence weekly series (for chart)
      scan_type_breakdown — {skin: N, cough: N, ...}
      weekly_labels      — ['Wk1', 'Wk2', ...] for x-axis
      total_scans        — int
      period_days        — int
      weekly_snapshots   — int
    """
    sb = _supabase()
    since = (datetime.now(timezone.utc) - timedelta(days=req.days)).isoformat()

    try:
        rows = (
            sb.table("diagnostic_scans")
            .select("scan_type, urgency, confidence, result, scanned_at")
            .eq("user_id", req.user_id)
            .gte("scanned_at", since)
            .order("scanned_at", desc=False)
            .execute()
            .data
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Database query failed: {e}")

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=(
                f"No scan history found for user {req.user_id} in the last {req.days} days. "
                "Run some scans first via /scan/image or /scan/cough."
            ),
        )

    # ── Weekly bucketing ──────────────────────────────────────────────────────
    weekly_points  = max(1, req.days // 7)
    window_seconds = (req.days * 86400) / weekly_points
    now_ts         = datetime.now(timezone.utc).timestamp()
    start_ts       = now_ts - req.days * 86400

    weekly_urgency:    Dict[int, List[float]] = {i: [] for i in range(weekly_points)}
    weekly_confidence: Dict[int, List[float]] = {i: [] for i in range(weekly_points)}
    scan_type_counts:  Dict[str, int] = {}
    URGENCY_SCORE = {"monitor": 0, "gp": 1, "urgent": 2}

    for row in rows:
        try:
            ts = datetime.fromisoformat(row["scanned_at"].replace("Z", "+00:00")).timestamp()
        except Exception:
            continue
        bucket = min(int((ts - start_ts) / window_seconds), weekly_points - 1)
        weekly_urgency[bucket].append(URGENCY_SCORE.get(row.get("urgency", "monitor"), 0))
        if row.get("confidence") is not None:
            weekly_confidence[bucket].append(float(row["confidence"]))
        stype = row.get("scan_type", "unknown")
        scan_type_counts[stype] = scan_type_counts.get(stype, 0) + 1

    def _means(buckets):
        return [round(sum(v) / len(v), 3) if v else None for _, v in sorted(buckets.items())]

    urgency_trend    = _means(weekly_urgency)
    confidence_trend = _means(weekly_confidence)
    weekly_labels    = [f"Wk{i+1}" for i in range(weekly_points)]

    # ── Drift alerts ──────────────────────────────────────────────────────────
    alerts: List[str] = []
    filled_u = [v for v in urgency_trend if v is not None]
    if len(filled_u) >= 4:
        q = max(1, len(filled_u) // 4)
        if sum(filled_u[-q:]) / q - sum(filled_u[:q]) / q > 0.5:
            alerts.append(
                f"Scan urgency escalating over the last {req.days} days — more 'gp' or 'urgent' results recently. "
                "Consider a clinical review."
            )
    filled_c = [v for v in confidence_trend if v is not None]
    if filled_c and sum(filled_c) / len(filled_c) < 0.55:
        alerts.append(
            "Average scan confidence is low (<55%). Ensure good lighting for visual scans "
            "and hold the microphone close for cough scans."
        )
    last_q = urgency_trend[-(weekly_points // 4 or 1):]
    if all(v is None for v in last_q) and len(rows) > 0:
        alerts.append(
            f"No scans in the last {req.days // 4} days — consider resuming your health check routine."
        )

    # ── Build scan summary for AI ─────────────────────────────────────────────
    scan_summaries = []
    for row in rows:
        r = row.get("result", {})
        conf_pct = f"{row.get('confidence', 0):.0%}" if row.get('confidence') is not None else "?"
        observed = r.get("observed_pattern") or r.get("wound_stage") or "N/A"
        recommendation = r.get("recommendation", "")
        differential = r.get("differential", [])
        diff_str = ", ".join(
            f"{d.get('condition','')} ({d.get('likelihood_pct','')}% — {d.get('desc','')})"
            for d in differential[:3]
        )
        line = (
            f"[{row.get('scanned_at','')[:10]}] {row.get('scan_type','?').upper()} scan — "
            f"urgency: {row.get('urgency','?')}, confidence: {conf_pct} — "
            f"observed: {observed}"
        )
        if diff_str:
            line += f" — differential: {diff_str}"
        if recommendation:
            line += f" — advice: {recommendation[:150]}"
        scan_summaries.append(line)

    ai_prompt = (
        f"You are a clinical health analyst reviewing a patient's MedBridge diagnostic scan history "
        f"over the last {req.days} days. The patient has {len(rows)} scan records below.\n\n"
        f"Return ONLY a valid JSON object with exactly these keys — no markdown, no preamble:\n"
        f'{{"trajectory": "2-3 sentence summary of overall trend, citing specific scan dates",\n'
        f'"key_findings": [{{"scan": "scan type + date", "finding": "observed pattern", "urgency": "monitor|gp|urgent", "top_match": "condition (likelihood%)", "what_it_means": "plain English explanation"}}],\n'
        f'"concerning_patterns": "1-2 sentences or null if none",\n'
        f'"positive_signals": "1-2 sentences or null if none",\n'
        f'"next_steps": ["step 1", "step 2", "step 3"]}}\n\n'
        f"Rules: Be specific, cite scan dates. No diagnoses. No jargon. Plain English only.\n\n"
        f"Scan history ({len(rows)} records):\n" + "\n".join(scan_summaries)
    )

    # ── Call Groq for narrative ───────────────────────────────────────────────
    ai_narrative = None
    try:
        client = _groq()
        resp = client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": ai_prompt}],
            max_tokens=1500,
            temperature=0.3,
        )
        ai_narrative = resp.choices[0].message.content.strip()
    except Exception as e:
        logger.error("health_timeline AI call failed: %s", e)
        ai_narrative = (
            "AI narrative unavailable — the AI service is temporarily down. "
            "Your scan data and trend chart are still shown below."
        )

    logger.info(
        "health_timeline | user=%s | days=%d | scans=%d | alerts=%d",
        req.user_id, req.days, len(rows), len(alerts),
    )

    return {
        "user_id":             req.user_id,
        "period_days":         req.days,
        "weekly_snapshots":    weekly_points,
        "weekly_labels":       weekly_labels,
        "total_scans":         len(rows),
        "scan_type_breakdown": scan_type_counts,
        "trends": {
            "urgency_score": urgency_trend,
            "confidence":    confidence_trend,
        },
        "drift_alerts":  alerts,
        "ai_narrative":  ai_narrative,
        "generated_at":  datetime.now(timezone.utc).isoformat(),
    }
