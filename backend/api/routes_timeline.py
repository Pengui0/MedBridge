"""
Timeline Routes — MedBridge
Returns a unified, deduplicated timeline of all AI-generated reports for a user.
Sources: triage_reports + diagnostic_scans tables in Supabase (via PostgREST httpx).
"""
import logging
from fastapi import APIRouter, Depends, HTTPException, Query
import httpx

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.timeline")
router = APIRouter()

SCAN_LABELS = {
    "skin":  "Skin Scan",
    "eye":   "Eye Scan",
    "nail":  "Nail Scan",
    "wound": "Wound Scan",
    "cough": "Cough Analysis",
}


def _normalize_symptom(s: str) -> str:
    """Lowercase + strip for dedup key."""
    return (s or "").lower().strip()[:120]


def _supa_headers(settings) -> dict:
    return {
        "apikey": settings.SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
        "Accept": "application/json",
    }


@router.get("/report-timeline")
def get_report_timeline(
    limit: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(get_current_user),
):
    """
    Returns deduplicated unified timeline of AI reports for the current user.
    Each entry includes a repeat_count if the same topic was generated multiple times.
    """
    user_id = current_user.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token")

    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        raise HTTPException(status_code=503, detail="Database unavailable: Supabase not configured")

    base = settings.SUPABASE_URL
    headers = _supa_headers(settings)
    entries = []

    try:
        triage_resp = httpx.get(
            f"{base}/rest/v1/triage_reports",
            headers=headers,
            params={
                "select": "id,initial_symptoms,urgency,specialty_needed,clinical_summary,conditions,created_at",
                "user_id": f"eq.{user_id}",
                "order": "created_at.desc",
                "limit": str(limit),
            },
            timeout=5,
        )
        triage_rows = triage_resp.json() if triage_resp.status_code == 200 else []
        for row in triage_rows:
            conditions = row.get("conditions") or []
            top_condition = conditions[0].get("name", "") if conditions else ""
            entries.append({
                "id":          row["id"],
                "source":      "triage",
                "label":       "Symptom Triage",
                "topic_key":   f"triage::{_normalize_symptom(row.get('initial_symptoms', ''))}",
                "title":       row.get("initial_symptoms") or "Symptom Check",
                "subtitle":    top_condition or row.get("specialty_needed", ""),
                "urgency":     row.get("urgency", ""),
                "summary":     (row.get("clinical_summary") or "")[:200],
                "created_at":  row.get("created_at", ""),
                "raw":         row,
            })
    except Exception as e:
        logger.warning("Failed to fetch triage_reports: %s", e)

    try:
        scan_resp = httpx.get(
            f"{base}/rest/v1/diagnostic_scans",
            headers=headers,
            params={
                "select": "id,scan_type,urgency,confidence,result,scanned_at",
                "user_id": f"eq.{user_id}",
                "order": "scanned_at.desc",
                "limit": str(limit),
            },
            timeout=5,
        )
        scan_rows = scan_resp.json() if scan_resp.status_code == 200 else []
        for row in scan_rows:
            scan_type = row.get("scan_type", "")
            result    = row.get("result") or {}
            diff      = result.get("differential") or []
            top_cond  = diff[0].get("condition", "") if diff else result.get("observed_pattern", "")
            entries.append({
                "id":          row["id"],
                "source":      "scan",
                "label":       SCAN_LABELS.get(scan_type, scan_type.title() + " Scan"),
                "topic_key":   f"scan::{scan_type}",
                "title":       SCAN_LABELS.get(scan_type, scan_type.title()),
                "subtitle":    top_cond or result.get("observed_pattern", ""),
                "urgency":     row.get("urgency", ""),
                "confidence":  row.get("confidence"),
                "summary":     (result.get("recommendation") or result.get("observed_pattern") or "")[:200],
                "created_at":  row.get("scanned_at", ""),
                "raw":         row,
            })
    except Exception as e:
        logger.warning("Failed to fetch diagnostic_scans: %s", e)

    entries.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    seen = {}
    for entry in entries:
        key = entry["topic_key"]
        if key not in seen:
            entry["repeat_count"] = 1
            seen[key] = entry
        else:
            seen[key]["repeat_count"] += 1

    timeline = list(seen.values())
    timeline.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    return {
        "user_id":       user_id,
        "total_unique":  len(timeline),
        "timeline":      timeline,
    }
