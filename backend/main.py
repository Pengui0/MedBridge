"""
MedBridge Backend — FastAPI
Run: uvicorn backend.main:app --reload --port 8000
"""
import logging
import os
from dotenv import load_dotenv
load_dotenv()

import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from backend.api.routes_diagnostics import router as diagnostics_router
from backend.api.routes_timeline    import router as timeline_router
from backend.api.routes_voice       import router as voice_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("medbridge")

try:
    from backend.api.routes_symptom     import router as symptom_router
    from backend.api.routes_companion   import router as companion_router
    from backend.api.routes_care        import router as care_router
    from backend.api.routes_auth        import router as auth_router
    from backend.api.routes_gov         import router as gov_router
    from backend.api.routes_teleconsult import router as teleconsult_router
    from backend.core.config            import get_settings
except ImportError:
    from api.routes_symptom     import router as symptom_router
    from api.routes_companion   import router as companion_router
    from api.routes_care        import router as care_router
    from api.routes_auth        import router as auth_router
    from api.routes_gov         import router as gov_router
    from api.routes_teleconsult import router as teleconsult_router
    from core.config            import get_settings

settings = get_settings()

# ── Sentry ────────────────────────────────────────────────────────────────────
if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        integrations=[
            StarletteIntegration(transaction_style="endpoint"),
            FastApiIntegration(transaction_style="endpoint"),
        ],
        traces_sample_rate=0.2,   # 20% of requests traced — adjust as needed
        profiles_sample_rate=0.1,
        environment="production" if not settings.DEBUG else "development",
        send_default_pii=False,   # HIPAA-adjacent: never send PII to Sentry
    )
    logger.info("Sentry initialized")
else:
    logger.warning("SENTRY_DSN not set — error tracking disabled")

# ── Rate limiter ──────────────────────────────────────────────────────────────
limiter = Limiter(key_func=get_remote_address)

# ── App ───────────────────────────────────────────────────────────────────────
app = FastAPI(
    title="MedBridge API",
    version="3.2.0",
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router,         prefix="/api/auth",        tags=["auth"])
app.include_router(symptom_router,      prefix="/api/symptom",     tags=["symptom"])
app.include_router(companion_router,    prefix="/api/companion",   tags=["companion"])
app.include_router(care_router,         prefix="/api/care",        tags=["care"])
app.include_router(gov_router,          prefix="/api/gov",         tags=["government"])
app.include_router(teleconsult_router,  prefix="/api/teleconsult", tags=["teleconsult"])
app.include_router(diagnostics_router, prefix="/api/diagnostics", tags=["diagnostics"])
app.include_router(timeline_router,    prefix="/api/timeline",    tags=["timeline"])
app.include_router(voice_router,       prefix="/api/voice",       tags=["voice"])

@app.get("/")
def root():
    return {
        "status": "MedBridge API v3.2 running",
        "groq_configured":        bool(settings.GROQ_API_KEY),
        "wispr_flow_configured":  bool(settings.WISPR_FLOW_API_KEY),
        "supabase_configured":    bool(settings.SUPABASE_URL),
        "jwt_configured":         bool(settings.SUPABASE_JWT_SECRET),
        "sentry_configured":      bool(settings.SENTRY_DSN),
        "redis_configured":       bool(settings.REDIS_URL),
    }


@app.get("/health")
def health():
    issues = []
    if not settings.GROQ_API_KEY:       issues.append("GROQ_API_KEY not set")
    if not settings.SUPABASE_URL:       issues.append("SUPABASE_URL not set")
    if not settings.SUPABASE_JWT_SECRET: issues.append("SUPABASE_JWT_SECRET not set — auth will not work")
    if not settings.SENTRY_DSN:         issues.append("SENTRY_DSN not set — error tracking disabled")
    if not settings.REDIS_URL:          issues.append("REDIS_URL not set — teleconsult queue is in-memory only")
    return {"ok": len([i for i in issues if "auth" in i or "KEY" in i]) == 0, "issues": issues}