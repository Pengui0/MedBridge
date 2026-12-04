"""
Timeline Routes — MedBridge
Returns a unified, deduplicated timeline of all AI-generated reports for a user.
Sources: triage_reports + diagnostic_scans tables in Supabase.

Deduplication logic:
- For triage reports: same initial_symptoms (normalized) within 1 hour → deduplicated (count bumped)
- For diagnostic scans: same scan_type within 1 hour → deduplicated (count bumped)
- Each unique "topic" appears once with a `repeat_count` field
"""
import logging
from datetime import datetime, timezone
from typing import Optional
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from supabase import create_client

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.timeline")
router = APIRouter()


def _supabase():
    try:
        settings = get_settings()
        if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
            raise ValueError("Supabase not configured")
        return create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_KEY)
    except Exception as e:
        logger.error("Supabase client init failed: %s", e)
        raise HTTPException(status_code=503, detail=f"Database unavailable: {e}")


def _normalize_symptom(s: str) -> str:
    """Lowercase + strip for dedup key."""
    return (s or "").lower().strip()[:120]


SCAN_LABELS = {
    "skin":  "Skin Scan",
    "eye":   "Eye Scan",
    "nail":  "Nail Scan",
    "wound": "Wound Scan",
    "cough": "Cough Analysis",
}

URGENCY_ORDER = {"EMERGENCY": 4, "urgent": 3, "URGENT": 3, "ROUTINE": 2, "gp": 2, "HOME_CARE": 1, "monitor": 1, "low": 1}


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

    sb = _supabase()
    entries = []

    # ── 1. Fetch triage reports ───────────────────────────────────────────────
    try:
        triage_res = (
            sb.table("triage_reports")
            .select("id, initial_symptoms, urgency, specialty_needed, clinical_summary, conditions, created_at")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        for row in (triage_res.data or []):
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

    # ── 2. Fetch diagnostic scans ─────────────────────────────────────────────
    try:
        scan_res = (
            sb.table("diagnostic_scans")
            .select("id, scan_type, urgency, confidence, result, scanned_at")
            .eq("user_id", user_id)
            .order("scanned_at", desc=True)
            .limit(limit)
            .execute()
        )
        for row in (scan_res.data or []):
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

    # ── 3. Sort all entries newest-first ──────────────────────────────────────
    entries.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    # ── 4. Deduplicate: same topic_key → count repeats, keep first (newest) ──
    seen: dict[str, dict] = {}         # topic_key → entry
    for entry in entries:
        key = entry["topic_key"]
        if key not in seen:
            entry["repeat_count"] = 1
            seen[key] = entry
        else:
            seen[key]["repeat_count"] += 1

    timeline = list(seen.values())
    # Re-sort after dedup (order may have shifted)
    timeline.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    return {
        "user_id":       user_id,
        "total_unique":  len(timeline),
        "timeline":      timeline,
    }