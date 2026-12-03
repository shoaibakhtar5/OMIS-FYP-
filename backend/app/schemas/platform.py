"""Access requests and platform administration schemas (EP-01, EP-43 to EP-48).

openapi.yaml: OrganizationAccessRequest, OrganizationAccessRequestResult,
PlatformOrganization, ApproveOrganizationResponse, RejectOrganizationRequest,
PlatformAuditEvent (docs/ISSUES.md #23).
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import EmailStr, Field, field_validator

from app.core.enums import OrganizationStatus
from app.schemas.auth import PasswordLink, UserResponse
from app.schemas.common import CamelModel
from app.schemas.organization import AuditEventResponse


def _required_text(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("This field is required.")
    return cleaned


class OrganizationAccessRequest(CamelModel):
    organization_name: str = Field(max_length=120)
    contact_name: str = Field(max_length=80)
    contact_email: EmailStr
    message: str | None = Field(default=None, max_length=500)

    _names = field_validator("organization_name", "contact_name")(_required_text)

    @field_validator("message")
    @classmethod
    def _empty_message_is_none(cls, value: str | None) -> str | None:
        return value.strip() or None if value else None


class OrganizationAccessRequestResult(CamelModel):
    status: Literal["PENDING"] = "PENDING"


class PlatformOrganization(CamelModel):
    id: uuid.UUID
    name: str
    status: OrganizationStatus
    contact_name: str
    contact_email: str
    message: str | None
    user_count: int
    created_at: datetime
    decided_at: datetime | None
    rejection_reason: str | None


class ApproveOrganizationResponse(CamelModel):
    organization: PlatformOrganization
    first_account: UserResponse
    password_link: PasswordLink


class RejectOrganizationRequest(CamelModel):
    reason: str | None = Field(default=None, max_length=500)


class PlatformAuditEvent(AuditEventResponse):
    organization_id: uuid.UUID | None
    organization_name: str | None
