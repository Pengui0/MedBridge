"""
Security utilities for MedBridge.
- Verifies Supabase-issued JWTs on every protected backend route.
- Provides bcrypt helpers using the bcrypt package directly.
"""
import logging
from typing import Optional

import bcrypt
import httpx
import jwt as pyjwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from backend.core.config import get_settings

logger = logging.getLogger("medbridge.security")

_bearer = HTTPBearer(auto_error=False)


# ── Password hashing (legacy migration path; Supabase Auth is preferred for new users) ──

def hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


# ── Supabase JWT verification ──

def _verify_supabase_token(token: str) -> Optional[dict]:
    settings = get_settings()
    if not settings.SUPABASE_URL:
        return None

    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": settings.SUPABASE_SERVICE_KEY,
                "Accept": "application/json",
            },
            timeout=5,
        )
        if resp.status_code == 200:
            user_info = resp.json()
            return {"sub": user_info.get("id"), "email": user_info.get("email", "")}
        logger.warning(
            "Supabase auth fallback returned %s: %s",
            resp.status_code,
            resp.text,
        )
    except Exception as exc:
        logger.warning("Supabase auth fallback verification failed: %s", exc)
    return None


def _decode_supabase_jwt(token: str) -> dict:
    settings = get_settings()
    if not settings.SUPABASE_JWT_SECRET:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Auth service not configured (missing SUPABASE_JWT_SECRET).",
        )
    try:
        payload = pyjwt.decode(
            token,
            settings.SUPABASE_JWT_SECRET,
            algorithms=["HS256", "RS256"],
            audience="authenticated",
        )
        return payload
    except pyjwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token has expired. Please log in again.")
    except pyjwt.InvalidTokenError as e:
        logger.warning("Invalid JWT: %s", e)
        fallback = _verify_supabase_token(token)
        if fallback:
            return fallback
        raise HTTPException(status_code=401, detail="Invalid authentication token.")


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> dict:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _decode_supabase_jwt(credentials.credentials)


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> Optional[dict]:
    if not credentials:
        return None
    try:
        return _decode_supabase_jwt(credentials.credentials)
    except HTTPException:
        return None
