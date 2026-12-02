"""Authentication and session schemas matching frontend/src/types/auth.ts (EP-01 to EP-06)."""

import uuid
from datetime import datetime

from pydantic import EmailStr, Field, field_validator

from app.core.enums import UserRole, UserStatus
from app.core.security import validate_password_policy
from app.schemas.common import CamelModel


def _check_password_policy(password: str) -> str:
    errors = validate_password_policy(password)
    if errors:
        raise ValueError(" ".join(errors))
    return password


class UserResponse(CamelModel):
    """Public user representation matching frontend User type (auth.ts).

    Uses orgId to match frontend contract (not organizationId).
    """

    id: uuid.UUID
    org_id: uuid.UUID  # serialises as "orgId" via camelCase alias
    name: str
    email: str
    role: UserRole
    department: str | None = None
    status: UserStatus
    created_at: datetime
    last_login_at: datetime | None = None


class ProfileResponse(UserResponse):
    """Own profile (EP-11, openapi Profile): User plus the organization name for the
    header of every screen (UI-01). Other roles cannot read the organization
    settings (EP-12), so the name comes with the profile (docs/ISSUES.md item 18).
    """

    organization_name: str


class OrganizationSummary(CamelModel):
    """Minimal org metadata returned on registration."""

    id: uuid.UUID
    name: str


# ---- EP-01: Register organization (UC-01, FR-UM-01) ---------------------


class RegisterOrganizationRequest(CamelModel):
    """Create a new tenant org and its first Super Admin."""

    organization_name: str = Field(min_length=1, max_length=150)
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

    @field_validator("organization_name", "name")
    @classmethod
    def _strip(cls, v: str) -> str:
        c = v.strip()
        if not c:
            raise ValueError("Must not be blank.")
        return c

    @field_validator("password")
    @classmethod
    def _pwd(cls, v: str) -> str:
        return _check_password_policy(v)


# ---- EP-02: Login (UC-02, FR-UM-02) ------------------------------------


class LoginRequest(CamelModel):
    """Authenticate with email and password."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


# ---- TokenPair – returned by login, register, refresh (matches frontend TokenPair) ----


class TokenPair(CamelModel):
    """Short-lived access token + long-lived refresh token (NFR-SEC-03).

    Matches frontend/src/types/auth.ts TokenPair exactly.
    """

    access_token: str
    refresh_token: str
    expires_in: int  # seconds until access token expires


# ---- EP-03: Refresh (NFR-SEC-03) ----------------------------------------


class RefreshRequest(CamelModel):
    """Rotate refresh token and issue a fresh access token."""

    refresh_token: str = Field(min_length=1)


# ---- EP-04: Logout (UC-02, FR-UM-05) ------------------------------------


class LogoutRequest(CamelModel):
    """Revoke refresh token and end session."""

    refresh_token: str = Field(min_length=1)


# ---- EP-05/06: Password reset (UC-03, FR-UM-06) -------------------------


class PasswordResetRequest(CamelModel):
    """Request a password reset link by email."""

    email: EmailStr


class PasswordResetConfirmRequest(CamelModel):
    """Set a password using a reset or invitation token (EP-06)."""

    token: str = Field(min_length=1)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def _pwd(cls, v: str) -> str:
        return _check_password_policy(v)


# ---- PasswordLink – returned by EP-07 and EP-09 (FR-UM-10) -------------


class PasswordLink(CamelModel):
    """One-time setup/reset link. link only present when email is not configured."""

    link: str | None = None
    expires_at: datetime
    email_sent: bool
