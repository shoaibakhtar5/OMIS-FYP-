"""Application configuration loaded from environment variables (NFR-MNT-04, NFR-SEC-09)."""

from functools import lru_cache
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings for the OMIS Backend API."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "OMIS Backend API"
    api_v1_prefix: str = "/api/v1"
    environment: str = "development"
    log_level: str = "INFO"

    # Database (DBR-01)
    database_url: str = "postgresql+psycopg://omis:omis@localhost:5432/omis"
    test_database_url: str = "postgresql+psycopg://omis:omis@localhost:5432/omis_test"

    # Security & Tokens (NFR-SEC-03, NFR-SEC-09, NFR-SEC-14, FR-UM-06, FR-UM-10)
    jwt_secret: str = Field(default="dev-only-insecure-secret-change-in-env", min_length=16)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = Field(default=30, ge=1)
    refresh_token_days: int = Field(default=7, ge=1)
    password_reset_minutes: int = Field(default=30, ge=1)
    invitation_token_days: int = Field(default=7, ge=1)
    inactivity_timeout_minutes: int = Field(default=30, ge=1)
    inactivity_touch_interval_seconds: int = Field(default=60, ge=1)

    # Lockout & Rate Limiting (FR-UM-04, NFR-SEC-10)
    login_max_failed_attempts: int = Field(default=5, ge=1)
    login_lockout_minutes: int = Field(default=15, ge=1)
    login_rate_limit_requests: int = Field(default=10, ge=1)
    login_rate_limit_window_seconds: int = Field(default=60, ge=1)

    # CORS & Frontend (CI-08)
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["http://localhost:5173"])
    frontend_app_url: str = "http://localhost:5173"

    # SMTP Email (SW-07, DEP-04) - leave smtp_host empty to use stub mode
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from_email: str = "noreply@omis.local"
    smtp_use_tls: bool = True

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: object) -> list[str]:
        if isinstance(value, list):
            return [str(v).strip() for v in value if str(v).strip()]
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                import json

                parsed = json.loads(stripped)
                return [str(v).strip() for v in parsed if str(v).strip()]
            return [item.strip() for item in stripped.split(",") if item.strip()]
        raise ValueError("Invalid CORS_ORIGINS configuration")

    @property
    def is_email_configured(self) -> bool:
        """Return True when an SMTP host is configured."""
        return bool(self.smtp_host and self.smtp_host.strip())


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
