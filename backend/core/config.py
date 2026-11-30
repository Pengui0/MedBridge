"""
Centralized configuration — all secrets loaded from environment.
"""
from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(__import__('pathlib').Path(__file__).parent.parent / ".env"),
        case_sensitive=True,
        extra="ignore"
    )

    # Groq AI
    GROQ_API_KEY: str = ""

    # Wispr Flow Voice Interface API (optional — backend proxy only, never expose to frontend)
    WISPR_FLOW_API_KEY: str = ""
    WISPR_FLOW_API_URL: str = "https://platform-api.wisprflow.ai/api/v1/dash/api"

    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""
    DEBUG: bool = False
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000,http://127.0.0.1:5173"

    # Sentry — get DSN from https://sentry.io → Project → Settings → Client Keys
    SENTRY_DSN: str = ""

    # Redis — for teleconsult queue persistence
    # Format: redis://localhost:6379/0  OR  rediss://user:pass@host:6380/0 (TLS)
    REDIS_URL: str = ""

    @property
    def origins_list(self) -> list:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",")]


@lru_cache()
def get_settings() -> Settings:
    return Settings()
