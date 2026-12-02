"""User management, directory, and profile schemas (EP-07 to EP-11).

Matches frontend/src/types/auth.ts (CreateUserRequest, UpdateUserRequest, etc.)
"""

import uuid

from pydantic import EmailStr, Field, field_validator, model_validator

from app.core.enums import UserRole, UserStatus
from app.core.security import validate_password_policy
from app.schemas.auth import PasswordLink, UserResponse
from app.schemas.common import CamelModel

# ---- EP-07: Create user (UC-04, FR-UM-07) ---------------------------------


class CreateUserRequest(CamelModel):
    """The CEO or HR Manager invites a new user to the organization."""

    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    role: UserRole
    department: str | None = Field(default=None, max_length=100)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        c = v.strip()
        if not c:
            raise ValueError("Name must not be blank.")
        return c

    @field_validator("role")
    @classmethod
    def _not_super_admin(cls, v: UserRole) -> UserRole:
        """FR-UM-08: Super Admin cannot be created via this endpoint."""
        if v == UserRole.SUPER_ADMIN:
            raise ValueError("Cannot create a Super Admin user via this endpoint.")
        return v


class CreateUserResponse(CamelModel):
    """EP-07 response – matches frontend CreateUserResponse."""

    user: UserResponse
    password_link: PasswordLink


# ---- EP-08: Update user (UC-05, FR-UM-09) ---------------------------------


class UpdateUserRequest(CamelModel):
    """The CEO or HR Manager changes role, status, name, or department."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    role: UserRole | None = None
    department: str | None = Field(default=None, max_length=100)
    status: UserStatus | None = None

    @field_validator("role")
    @classmethod
    def _not_super_admin(cls, v: UserRole | None) -> UserRole | None:
        """Accounts of an organization never get the platform role (docs/ISSUES.md #23)."""
        if v == UserRole.SUPER_ADMIN:
            raise ValueError("Choose a role of the organization.")
        return v

    @field_validator("status")
    @classmethod
    def _no_invited(cls, v: UserStatus | None) -> UserStatus | None:
        if v == UserStatus.INVITED:
            raise ValueError("Cannot manually set status to INVITED.")
        return v

    @model_validator(mode="after")
    def _require_one(self) -> "UpdateUserRequest":
        provided = {f for f in self.model_fields_set if getattr(self, f) is not None}
        if not provided:
            raise ValueError("At least one field must be provided.")
        return self


# ---- EP-09: Issue password link (FR-UM-10) --------------------------------


class PasswordLinkResponse(CamelModel):
    """Response from POST /users/{id}/password-link."""

    password_link: PasswordLink


# ---- EP-10: User directory (UC-07) ----------------------------------------


class DirectoryEntry(CamelModel):
    """Active user entry for participant/owner pickers – matches frontend DirectoryEntry."""

    id: uuid.UUID
    name: str
    role: UserRole
    department: str | None = None


# ---- EP-11: Profile (FR-UM-14) --------------------------------------------


class UpdateProfileRequest(CamelModel):
    """Signed-in user edits own name, department, or password (EP-11)."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    department: str | None = Field(default=None, max_length=100)
    current_password: str | None = Field(default=None, max_length=128)
    new_password: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _pwd(cls, v: str | None) -> str | None:
        if v is None:
            return None
        errors = validate_password_policy(v)
        if errors:
            raise ValueError(" ".join(errors))
        return v

    @model_validator(mode="after")
    def _check_pwd_change(self) -> "UpdateProfileRequest":
        if self.new_password and not self.current_password:
            raise ValueError("current_password is required to set a new password.")
        return self
