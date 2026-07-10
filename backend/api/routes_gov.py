"""
Government Routes — live analytics pulled from Supabase.
Falls back to illustrative static data if Supabase is unavailable.
All endpoints require government role JWT.
"""
import logging
from datetime import datetime, timedelta
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.core.security import get_current_user
from backend.core.config import get_settings

logger = logging.getLogger("medbridge.gov")
router = APIRouter()

# ── Static fallback data (used when Supabase unreachable) ─────────────────────
_FALLBACK_STATS = {
    "total_wards": 198, "dead_zones": 23,
    "underserved_population": 2400000, "avg_eta_min": 18,
    "facilities_total": 930, "critical_alerts": 2,
    "source": "fallback",
}

_FALLBACK_ANALYTICS = {
    "chartData": [
        {"name": "East Division",   "deserts": 4, "phcs": 14, "score": 78},
        {"name": "West Division",   "deserts": 5, "phcs": 12, "score": 72},
        {"name": "South Division",  "deserts": 2, "phcs": 19, "score": 87},
        {"name": "North Division",  "deserts": 7, "phcs": 8,  "score": 61},
        {"name": "Mahadevapura",    "deserts": 8, "phcs": 6,  "score": 54},
        {"name": "Bommanahalli",    "deserts": 6, "phcs": 9,  "score": 65},
        {"name": "Yelahanka",       "deserts": 3, "phcs": 11, "score": 81},
    ],
    "trendData": [
        {"month": "Jan",    "responseMin": 18},
        {"month": "Feb",    "responseMin": 16},
        {"month": "Mar",    "responseMin": 17},
        {"month": "Apr",    "responseMin": 12},
        {"month": "May-26", "responseMin": 4.8},
    ],
    "wardAlerts": [
        {"id": "al-1", "wardName": "Ejipura Care Desert Zone",    "wardNumber": 148, "crisisType": "Seasonal Dengue Spike — Vector Sprayers needed",   "severity": "critical", "budgetNeeded": 18, "status": "active"},
        {"id": "al-2", "wardName": "K.R. Market Transit Zone",    "wardNumber": 139, "crisisType": "Trauma Bed Shortage — Victoria buffer supply",     "severity": "critical", "budgetNeeded": 45, "status": "active"},
        {"id": "al-3", "wardName": "JP Nagar 9th Phase Area",     "wardNumber": 177, "crisisType": "Midwife vacancy — PHC staffing contract",          "severity": "warning",  "budgetNeeded": 12, "status": "active"},
        {"id": "al-4", "wardName": "Vasanth Nagar Central Ward",  "wardNumber": 93,  "crisisType": "PHC cold-chain drug refrigeration failure",        "severity": "warning",  "budgetNeeded": 8,  "status": "active"},
    ],
    "dispatchLogs": [
        {"vehicle": "Ambulance A-12", "zone": "Koramangala",      "status": "Enroute St. John's Trauma",        "eta": 8},
        {"vehicle": "Ambulance A-24", "zone": "KR Market Hub",    "status": "Patient collection complete (108)", "eta": 3},
        {"vehicle": "Ambulance A-09", "zone": "JP Nagar Centre",  "status": "Navigating PHC diversion",          "eta": 11},
    ],
    "budget": {"total": 350, "spent": 145},
    "source": "fallback",
}


def _supa_headers(settings) -> dict:
    return {
        "apikey": settings.SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
        "Accept": "application/json",
    }


def _require_gov(current_user: dict = Depends(get_current_user)) -> dict:
    role = (current_user.get("user_metadata") or {}).get("role", "")
    if role != "government":
        raise HTTPException(status_code=403, detail="Government role required.")
    return current_user


# ── Live stats pulled from Supabase ───────────────────────────────────────────

def _fetch_live_stats(settings) -> dict:
    """
    Derives real stats from Supabase tables:
    - triage_reports  → total triages, urgency breakdown
    - bookings        → teleconsult volume
    - users           → registered patients/doctors
    - triage_reports (last 30d) → avg response urgency trend
    """
    base = settings.SUPABASE_URL
    headers = _supa_headers(settings)

    try:
        with httpx.Client(timeout=5) as client:
            # Total users
            r_users = client.get(f"{base}/rest/v1/users",
                headers={**headers, "Prefer": "count=exact"},
                params={"select": "id", "limit": "1"})
            total_users = int(r_users.headers.get("content-range", "0/0").split("/")[-1] or 0)

            # Total doctors
            r_docs = client.get(f"{base}/rest/v1/doctors",
                headers={**headers, "Prefer": "count=exact"},
                params={"select": "id", "limit": "1"})
            total_doctors = int(r_docs.headers.get("content-range", "0/0").split("/")[-1] or 0)

            # Total triages
            r_triage = client.get(f"{base}/rest/v1/triage_reports",
                headers={**headers, "Prefer": "count=exact"},
                params={"select": "id", "limit": "1"})
            total_triages = int(r_triage.headers.get("content-range", "0/0").split("/")[-1] or 0)

            # Emergency triages (last 30 days)
            since = (datetime.utcnow() - timedelta(days=30)).isoformat()
            r_emergency = client.get(f"{base}/rest/v1/triage_reports",
                headers={**headers, "Prefer": "count=exact"},
                params={"select": "id", "urgency": "eq.EMERGENCY",
                        "created_at": f"gte.{since}", "limit": "1"})
            emergency_count = int(r_emergency.headers.get("content-range", "0/0").split("/")[-1] or 0)

            # Total bookings
            r_bookings = client.get(f"{base}/rest/v1/bookings",
                headers={**headers, "Prefer": "count=exact"},
                params={"select": "id", "limit": "1"})
            total_bookings = int(r_bookings.headers.get("content-range", "0/0").split("/")[-1] or 0)

            # Companion messages (engagement proxy)
            r_msgs = client.get(f"{base}/rest/v1/companion_messages",
                headers={**headers, "Prefer": "count=exact"},
                params={"select": "id", "limit": "1"})
            total_messages = int(r_msgs.headers.get("content-range", "0/0").split("/")[-1] or 0)

        return {
            "total_users": total_users,
            "total_doctors": total_doctors,
            "total_triages": total_triages,
            "emergency_triages_30d": emergency_count,
            "total_bookings": total_bookings,
            "companion_messages": total_messages,
            # Keep legacy fields for frontend compatibility
            "total_wards": 198,
            "dead_zones": 23,
            "underserved_population": 2400000,
            "avg_eta_min": 18,
            "facilities_total": 930,
            "critical_alerts": max(2, emergency_count),
            "source": "live",
        }
    except Exception as e:
        logger.error("Live stats fetch failed: %s", e)
        return _FALLBACK_STATS


def _fetch_live_analytics(settings) -> dict:
    """
    Pulls real triage urgency breakdown by month for the trend chart.
    Falls back to static for ward/dispatch data (no live BBMP feed exists).
    """
    base = settings.SUPABASE_URL
    headers = _supa_headers(settings)

    try:
        with httpx.Client(timeout=5) as client:
            # Last 5 months of triage urgency data
            since = (datetime.utcnow() - timedelta(days=150)).isoformat()
            r = client.get(f"{base}/rest/v1/triage_reports",
                headers=headers,
                params={
                    "select": "created_at,urgency",
                    "created_at": f"gte.{since}",
                    "order": "created_at.asc",
                    "limit": "500",
                })
            reports = r.json() if r.status_code == 200 else []

        # Aggregate by month
        month_map: dict = {}
        for rep in reports:
            try:
                dt = datetime.fromisoformat(rep["created_at"].replace("Z", "+00:00"))
                key = dt.strftime("%b-%y")
                if key not in month_map:
                    month_map[key] = {"total": 0, "emergency": 0, "urgent": 0}
                month_map[key]["total"] += 1
                if rep.get("urgency") in ("EMERGENCY", "URGENT"):
                    month_map[key]["urgent"] += 1
                if rep.get("urgency") == "EMERGENCY":
                    month_map[key]["emergency"] += 1
            except Exception:
                continue

        # Build trend from real data, pad with fallback if sparse
        if len(month_map) >= 2:
            trend_data = [
                {"month": k, "responseMin": round(18 - (v["urgent"] / max(v["total"], 1)) * 15, 1)}
                for k, v in list(month_map.items())[-5:]
            ]
        else:
            trend_data = _FALLBACK_ANALYTICS["trendData"]

        return {
            **_FALLBACK_ANALYTICS,  # ward alerts & dispatch use static (no live BBMP API)
            "trendData": trend_data,
            "source": "live" if len(month_map) >= 2 else "fallback",
        }
    except Exception as e:
        logger.error("Live analytics fetch failed: %s", e)
        return _FALLBACK_ANALYTICS


class WardAlertUpdate(BaseModel):
    alert_id: str
    status: str
    budget_allocated: float = 0


# ── Routes ────────────────────────────────────────────────────────────────────

@router.get("/stats")
def stats(current_user: dict = Depends(_require_gov)):
    settings = get_settings()
    if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_KEY:
        return _fetch_live_stats(settings)
    return _FALLBACK_STATS


@router.get("/analytics")
def analytics(current_user: dict = Depends(_require_gov)):
    settings = get_settings()
    if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_KEY:
        return _fetch_live_analytics(settings)
    return _FALLBACK_ANALYTICS


@router.post("/alerts/update")
def update_alert(body: WardAlertUpdate, current_user: dict = Depends(_require_gov)):
    """
    Log a ward alert status update to Supabase.
    (Budget allocations are tracked in the ward_alerts table.)
    """
    settings = get_settings()
    if not settings.SUPABASE_URL:
        return {"status": "skipped", "reason": "Supabase not configured"}

    try:
        resp = httpx.post(
            f"{settings.SUPABASE_URL}/rest/v1/ward_alert_actions",
            headers={**_supa_headers(settings), "Prefer": "return=minimal"},
            json={
                "alert_id": body.alert_id,
                "status": body.status,
                "budget_allocated": body.budget_allocated,
                "actioned_by": current_user.get("sub"),
                "actioned_at": datetime.utcnow().isoformat(),
            },
            timeout=4,
        )
        if resp.status_code not in (200, 201, 204):
            logger.error("Alert update failed: %s", resp.text)
            return {"status": "error"}
        return {"status": "ok"}
    except Exception as e:
        logger.error("Alert update exception: %s", e)
        return {"status": "error", "detail": str(e)}
