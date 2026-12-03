"""User management service (UC-04/05, FR-UM-07 to FR-UM-14).

docs/ISSUES.md #23: the CEO and the HR Manager manage the users of their own
organization. Only the CEO creates or changes CEO accounts (CEO_ONLY), and nobody
changes their own role or status (OWN_ACCOUNT), so an organization always keeps an
active CEO.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import AuditAction, TokenPurpose, UserRole, UserStatus
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
)
from app.core.security import generate_opaque_token, hash_password, verify_password
from app.models.tenant import User
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.auth_token_repository import AuthTokenRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.user_repository import UserRepository


def _check_role(role: UserRole | None) -> None:
    """Accounts of an organization never get the platform role (FR-UM-08,
    docs/ISSUES.md #23)."""
    if role == UserRole.SUPER_ADMIN:
        raise BadRequestError(
            "Choose one of the organization's roles. The Super Admin role is not available.",
            code="INVALID_ROLE",
        )


def _require_ceo_for(actor: User, role: UserRole) -> None:
    if role == UserRole.CEO and actor.role != UserRole.CEO:
        raise ForbiddenError("Only the CEO can manage CEO accounts.", code="CEO_ONLY")


class UserService:
    def __init__(self, db: Session, settings: Settings) -> None:
        self._db = db
        self._settings = settings
        self._users = UserRepository(db)
        self._tokens = AuthTokenRepository(db)
        self._orgs = OrganizationRepository(db)
        self._audit = AuditEventRepository(db)

    def _require_user(self, user_id: uuid.UUID, org_id: uuid.UUID) -> User:
        user = self._users.get_by_id(user_id, org_id)
        if user is None:
            raise NotFoundError("User not found.")
        return user

    # ---- EP-07: list users ------------------------------------------------

    def list_users(self, *, org_id: uuid.UUID, page: int, page_size: int):
        return self._users.list_by_org(org_id, page=page, page_size=page_size)

    # ---- EP-07: create user (UC-04, FR-UM-07/10) ---------------------------

    def create_user(
        self,
        *,
        actor: User,
        name: str,
        email: str,
        role: UserRole,
        department: str | None,
    ) -> tuple[User, str, datetime]:
        """Returns (user, raw_invitation_token, token_expires_at)."""
        _check_role(role)
        _require_ceo_for(actor, role)
        existing = self._users.get_by_email(email)
        if existing:
            raise ConflictError(
                "An account with this email address already exists.", code="EMAIL_TAKEN"
            )
        new_user = self._users.create(
            org_id=actor.organization_id,
            name=name,
            email=email,
            role=role,
            department=department,
            status=UserStatus.INVITED,
        )
        # FR-UM-10: generate invitation token (stored as hash)
        raw_token = generate_opaque_token()
        expires_at = datetime.now(UTC) + timedelta(days=self._settings.invitation_token_days)
        self._tokens.create(
            org_id=actor.organization_id,
            user_id=new_user.id,
            purpose=TokenPurpose.INVITATION,
            raw_token=raw_token,
            expires_at=expires_at,
        )
        self._audit.append(
            org_id=actor.organization_id,
            actor_id=actor.id,
            action=AuditAction.USER_INVITED,
            object_type="user",
            object_id=str(new_user.id),
            object_label=new_user.name,
            details={"role": role, "email": email},
        )
        self._db.commit()
        return new_user, raw_token, expires_at

    # ---- EP-08: update user (UC-05, FR-UM-09) ------------------------------

    def update_user(
        self,
        *,
        actor: User,
        target_id: uuid.UUID,
        name: str | None,
        role: UserRole | None,
        department: str | None,
        status: UserStatus | None,
    ) -> User:
        _check_role(role)
        target = self._require_user(target_id, actor.organization_id)
        changes_role = role is not None and role != target.role
        changes_status = status is not None and status != target.status
        if target.id == actor.id and (changes_role or changes_status):
            raise BadRequestError("You cannot change your own role or status.", code="OWN_ACCOUNT")
        _require_ceo_for(actor, target.role)
        if role is not None:
            _require_ceo_for(actor, role)

        old_role = target.role
        old_status = target.status
        updated = self._users.update(
            target, name=name, role=role, department=department, status=status
        )

        # Revoke all sessions on deactivation (NFR-SEC-03)
        if status == UserStatus.DEACTIVATED:
            self._tokens.revoke_all_for_user(target.id, actor.organization_id)

        changes: dict = {}
        audit_action = AuditAction.USER_UPDATED
        if role and role != old_role:
            changes["role"] = {"from": old_role, "to": role}
            audit_action = AuditAction.ROLE_CHANGED
        if status and status != old_status:
            changes["status"] = {"from": old_status, "to": status}
            if status == UserStatus.DEACTIVATED:
                audit_action = AuditAction.USER_DEACTIVATED
            elif status == UserStatus.ACTIVE:
                audit_action = AuditAction.USER_REACTIVATED
        if name:
            changes["name"] = name

        self._audit.append(
            org_id=actor.organization_id,
            actor_id=actor.id,
            action=audit_action,
            object_type="user",
            object_id=str(target.id),
            object_label=updated.name,
            details=changes or None,
        )
        self._db.commit()
        return updated

    # ---- EP-09: issue password link (FR-UM-10) -----------------------------

    def issue_password_link(
        self,
        *,
        actor: User,
        target_id: uuid.UUID,
    ) -> tuple[str, datetime]:
        """Generate a fresh invitation/reset token for a user. Returns (raw_token, expires_at)."""
        target = self._require_user(target_id, actor.organization_id)
        _require_ceo_for(actor, target.role)
        # Revoke any existing invitation tokens
        self._tokens.revoke_all_for_user(target.id, actor.organization_id, TokenPurpose.INVITATION)
        raw_token = generate_opaque_token()
        expires_at = datetime.now(UTC) + timedelta(days=self._settings.invitation_token_days)
        self._tokens.create(
            org_id=actor.organization_id,
            user_id=target.id,
            purpose=TokenPurpose.INVITATION,
            raw_token=raw_token,
            expires_at=expires_at,
        )
        self._audit.append(
            org_id=actor.organization_id,
            actor_id=actor.id,
            action="password_link_issued",
            object_type="user",
            object_id=str(target.id),
            object_label=target.name,
        )
        self._db.commit()
        return raw_token, expires_at

    # ---- EP-10: user directory ---------------------------------------------

    def list_directory(self, *, org_id: uuid.UUID) -> list[User]:
        return self._users.list_active_by_org(org_id)

    # ---- EP-11: profile ----------------------------------------------------

    def get_profile(self, *, user: User) -> User:
        return user

    def update_profile(
        self,
        *,
        user: User,
        name: str | None,
        department: str | None,
        current_password: str | None,
        new_password: str | None,
    ) -> User:
        """FR-UM-14: users update their own profile. Password change requires current password."""
        updates: dict = {}
        if name:
            updates["name"] = name
        if department is not None:
            updates["department"] = department
        if new_password:
            if not verify_password(current_password or "", user.password_hash):
                raise BadRequestError("Current password is incorrect.", code="WRONG_PASSWORD")
            updates["password_hash"] = hash_password(new_password)
            # Revoke all refresh tokens on password change (NFR-SEC-03)
            self._tokens.revoke_all_for_user(user.id, user.organization_id, TokenPurpose.REFRESH)
            self._audit.append(
                org_id=user.organization_id,
                actor_id=user.id,
                action="password_changed",
                object_type="user",
                object_id=str(user.id),
                object_label=user.name,
            )
        updated = self._users.update(user, **updates)
        self._db.commit()
        return updated
