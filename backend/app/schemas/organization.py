"""Organization settings and audit event schemas (EP-12, EP-13).

Matches frontend/src/types/admin.ts (OrgSettings, AuditEvent).
"""

import uuid
from datetime import datetime
from zoneinfo import available_timezones

from pydantic import Field, field_validator

from app.core.enums import MeetingLanguage
from app.schemas.common import CamelModel, Paginated

_VALID_TZ = available_timezones()


# ---- EP-12: Organization settings (UC-06, FR-UM-15) -----------------------


class OrgSettings(CamelModel):
    """Organization settings – matches frontend/src/types/admin.ts OrgSettings."""

    organization_name: str
    retention_days: int
    default_language: MeetingLanguage
    time_zone: str
    consent_text: str = ""


class UpdateOrgSettingsRequest(CamelModel):
    """PUT /organization/settings – Super Admin updates tenant config."""

    organization_name: str = Field(min_length=1, max_length=150)
    retention_days: int = Field(ge=0, le=365)
    default_language: MeetingLanguage
    time_zone: str = Field(max_length=64)
    consent_text: str = Field(default="", max_length=2000)

    @field_validator("organization_name")
    @classmethod
    def _strip(cls, v: str) -> str:
        c = v.strip()
        if not c:
            raise ValueError("Organization name must not be blank.")
        return c

    @field_validator("time_zone")
    @classmethod
    def _tz(cls, v: str) -> str:
        if v.strip() not in _VALID_TZ:
            raise ValueError(f"Unknown IANA time zone: {v}")
        return v.strip()


# ---- EP-13: Audit events (FR-UM-16) ----------------------------------------


class AuditEventResponse(CamelModel):
    """One security/admin audit log entry – matches frontend AuditEvent."""

    id: str
    actor_id: uuid.UUID | None = None
    actor_name: str | None = None
    action: str
    object_type: str
    object_id: str | None = None
    object_label: str = ""
    created_at: datetime


class AuditEventListResponse(Paginated[AuditEventResponse]):
    """Paginated audit event list (UI-11)."""

    pass
