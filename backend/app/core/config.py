"""Application configuration loaded from environment variables (NFR-MNT-04, NFR-SEC-09)."""

from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_DEFAULT_DEV_JWT_SECRET = "dev-only-insecure-secret-change-in-env"
_DEFAULT_DEV_LIVEKIT_SECRET = "change-me-dev-livekit-secret-at-least-32-chars"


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
    # Seconds to wait for a database connection before answering 503 DATABASE_UNAVAILABLE
    database_connect_timeout_seconds: int = Field(default=5, ge=1)

    # Job queue broker (CMP-04, TBC-06 provisional: Celery with Redis)
    redis_url: str = "redis://localhost:6379/0"

    # Recording files (CMP-07, FR-MM-07, NFR-PERF-05, NFR-SEC-08)
    recordings_dir: str = "./storage/recordings"  # outside any public directory
    upload_chunk_bytes: int = Field(default=5 * 1024 * 1024, ge=1)
    max_upload_bytes: int = Field(default=500 * 1024 * 1024, ge=1)
    max_recording_seconds: int = Field(default=3 * 60 * 60, ge=1)
    playback_link_minutes: int = Field(default=10, ge=1)
    # A transcript segment scoring below this (0..1) is shown as low confidence (EP-24).
    low_confidence_below: float = Field(default=0.5, ge=0, le=1)

    # Live meetings (B-03): the self-hosted LiveKit server (docker-compose: livekit,
    # livekit-egress). livekit_url is what browsers connect to (JoinToken.serverUrl);
    # livekit_api_url is what this API calls (in Docker: http://livekit:7880).
    livekit_url: str = "ws://localhost:7880"
    livekit_api_url: str = "http://localhost:7880"
    livekit_api_key: str = "omis-dev"
    livekit_api_secret: str = _DEFAULT_DEV_LIVEKIT_SECRET
    # The recordings folder as the recorder (Egress) sees it: the same Docker volume.
    livekit_recordings_dir: str = "/data/recordings"
    join_token_minutes: int = Field(default=10, ge=1)  # FR-MM-04
    max_live_participants: int = Field(default=10, ge=1)  # FR-MM-24
    live_room_close_seconds: int = Field(default=300, ge=1)  # FR-MM-18: 5 minutes empty

    # Security & Tokens (NFR-SEC-03, NFR-SEC-09, NFR-SEC-14, FR-UM-06, FR-UM-10)
    jwt_secret: str = Field(default=_DEFAULT_DEV_JWT_SECRET, min_length=16)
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
    # "redis" shares the counts between API processes (NFR-SCL-01, docs/ISSUES.md #12);
    # "memory" keeps them in this process (development and tests).
    login_rate_limit_backend: Literal["memory", "redis"] = "memory"

    # CORS & Frontend (CI-08)
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173"]
    )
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

    @model_validator(mode="after")
    def _validate_jwt_secret_in_non_dev(self) -> "Settings":
        if self.environment.strip().lower() != "development" and (
            self.jwt_secret == _DEFAULT_DEV_JWT_SECRET or len(self.jwt_secret) < 32
        ):
            raise ValueError(
                "JWT_SECRET must be at least 32 characters and not the default value "
                "when ENVIRONMENT is not 'development'."
            )
        if self.environment.strip().lower() == "production" and (
            self.livekit_api_secret == _DEFAULT_DEV_LIVEKIT_SECRET
            or len(self.livekit_api_secret) < 32
        ):
            raise ValueError(
                "LIVEKIT_API_SECRET must be at least 32 characters and not the default value "
                "in production."
            )
        return self

    @property
    def is_email_configured(self) -> bool:
        """Return True when an SMTP host is configured."""
        return bool(self.smtp_host and self.smtp_host.strip())


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
