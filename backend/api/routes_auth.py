"""
Auth Routes — Supabase Auth integration.

Authentication is delegated entirely to Supabase Auth (signUp / signInWithPassword).
This backend validates Supabase JWTs and proxies profile operations to the users table.

Endpoints:
  POST /api/auth/verify   — Validate a Supabase JWT; return user profile
  GET  /api/auth/me       — Return current user profile (requires Bearer token)
  POST /api/auth/profile  — Upsert role/name after Supabase signup
"""
import logging
from typing import Optional

import httpx
import jwt as pyjwt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from backend.core.config import get_settings
from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.auth")
router = APIRouter()


class ProfileUpsert(BaseModel):
    user_id: str
    name: str
    email: str
    role: str = "citizen"


class TokenVerifyRequest(BaseModel):
    token: str


def _supa_headers(settings) -> dict:
    return {
        "apikey": settings.SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
    }


def _get_profile(user_id: str, settings) -> Optional[dict]:
    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/rest/v1/users",
            headers={**_supa_headers(settings), "Accept": "application/json"},
            params={"id": f"eq.{user_id}", "select": "id,name,email,role,profile_complete"},
            timeout=5,
        )
        rows = resp.json()
        return rows[0] if rows else None
    except Exception as e:
        logger.error("Supabase profile fetch failed: %s", e)
        return None


def _get_profile_by_email(email: str, settings) -> Optional[dict]:
    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/rest/v1/users",
            headers={**_supa_headers(settings), "Accept": "application/json"},
            params={
                "email": f"eq.{email.lower().strip()}",
                "select": "id,name,email,role,profile_complete",
            },
            timeout=5,
        )
        rows = resp.json()
        return rows[0] if rows else None
    except Exception as e:
        logger.error("Supabase profile fetch by email failed: %s", e)
        return None


@router.post("/verify")
def verify_token(req: TokenVerifyRequest):
    """Verify a Supabase JWT and return the matching user profile."""
    settings = get_settings()
    if not settings.SUPABASE_JWT_SECRET:
        raise HTTPException(status_code=503, detail="Auth service not configured (missing SUPABASE_JWT_SECRET).")
    try:
        payload = pyjwt.decode(
            req.token, settings.SUPABASE_JWT_SECRET,
            algorithms=["HS256"], audience="authenticated",
        )
    except pyjwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired.")
    except pyjwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token.")

    user_id = payload.get("sub")
    profile = _get_profile(user_id, settings) if settings.SUPABASE_URL else None

    return {
        "id": user_id,
        "email": payload.get("email", ""),
        "name": profile.get("name", "") if profile else "",
        "role": profile.get("role", "citizen") if profile else "citizen",
        "profile_complete": profile.get("profile_complete", False) if profile else False,
    }


@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    """Return current authenticated user profile. Requires Authorization: Bearer <token>."""
    settings = get_settings()
    user_id = current_user.get("sub")
    profile = _get_profile(user_id, settings) if settings.SUPABASE_URL else None
    return {
        "id": user_id,
        "email": current_user.get("email", ""),
        "name": profile.get("name", "") if profile else "",
        "role": profile.get("role", "citizen") if profile else "citizen",
        "profile_complete": profile.get("profile_complete", False) if profile else False,
    }


@router.post("/profile")
def upsert_profile(body: ProfileUpsert, current_user: dict = Depends(get_current_user)):
    """Upsert role/name into users table. Token subject must match user_id."""
    if current_user.get("sub") != body.user_id:
        raise HTTPException(status_code=403, detail="Cannot modify another user's profile.")

    settings = get_settings()
    if not settings.SUPABASE_URL:
        return {"status": "skipped", "reason": "Supabase not configured"}

    try:
        email = body.email.lower().strip()
        payload = {
            "name": body.name.strip(),
            "email": email,
            "role": body.role,
            "profile_complete": False,
        }

        existing_by_id = _get_profile(body.user_id, settings)
        if existing_by_id:
            resp = httpx.patch(
                f"{settings.SUPABASE_URL}/rest/v1/users",
                headers={**_supa_headers(settings), "Prefer": "return=minimal"},
                params={"id": f"eq.{body.user_id}"},
                json=payload,
                timeout=5,
            )
            if resp.status_code not in (200, 204):
                logger.error("Profile update failed: %s %s", resp.status_code, resp.text)
                raise HTTPException(status_code=500, detail="Profile save failed.")
            return {"status": "ok", "mode": "updated"}

        existing_by_email = _get_profile_by_email(email, settings)
        if existing_by_email and existing_by_email.get("id") != body.user_id:
            raise HTTPException(
                status_code=409,
                detail=(
                    "This email is already linked to another MedBridge profile. "
                    "Please sign in to that account, use a different email, or reset/remove the old account."
                ),
            )

        resp = httpx.post(
            f"{settings.SUPABASE_URL}/rest/v1/users",
            headers={**_supa_headers(settings), "Prefer": "return=minimal"},
            json={"id": body.user_id, **payload},
            timeout=5,
        )
        if resp.status_code not in (200, 201, 204) and "password" in resp.text.lower():
            resp = httpx.post(
                f"{settings.SUPABASE_URL}/rest/v1/users",
                headers={**_supa_headers(settings), "Prefer": "return=minimal"},
                json={"id": body.user_id, **payload, "password": ""},
                timeout=5,
            )
        if resp.status_code not in (200, 201, 204):
            logger.error("Profile insert failed: %s %s", resp.status_code, resp.text)
            raise HTTPException(status_code=500, detail="Profile save failed.")
        return {"status": "ok", "mode": "inserted"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Profile upsert exception: %s", e)
        raise HTTPException(status_code=500, detail="Internal error.")
