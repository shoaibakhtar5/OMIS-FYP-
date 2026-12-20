"""Authorization dependency and BR-07 meeting-content guard (NFR-SEC-01, BR-07).

Usage in routers:
    get_current_user = Depends(require_auth())                   # any authenticated role
    get_current_user = Depends(require_role(UserRole.SUPER_ADMIN))
    get_current_user = Depends(require_meeting_access())         # block super_admin (BR-07)
"""

import uuid
from datetime import UTC, datetime

import jwt
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.enums import OrganizationStatus, UserRole, UserStatus
from app.core.exceptions import AuthenticationError, ForbiddenError
from app.core.logging import get_logger
from app.core.security import decode_access_token, ensure_utc
from app.models.tenant import Organization, User
from app.repositories.auth_token_repository import AuthTokenRepository
from app.repositories.user_repository import UserRepository

logger = get_logger(__name__)

# Roles that may read meeting content (SRS Table 15, BR-07)
MEETING_CONTENT_ROLES: frozenset[UserRole] = frozenset(
    {
        UserRole.CEO,
        UserRole.PROJECT_MANAGER,
        UserRole.EMPLOYEE,
        UserRole.HR_MANAGER,
        UserRole.MARKETING_MANAGER,
    }
)

# Roles that can schedule meetings and review tasks (BR-15, BR-03)
MANAGER_ROLES: frozenset[UserRole] = frozenset(
    {
        UserRole.CEO,
        UserRole.PROJECT_MANAGER,
        UserRole.HR_MANAGER,
        UserRole.MARKETING_MANAGER,
    }
)


ORGANIZATION_SUSPENDED_MESSAGE = (
    "Your organization's access to OMIS is suspended. Contact the OMIS administrator."
)


def ensure_organization_active(db: Session, user: User) -> None:
    """docs/ISSUES.md #23: users of a suspended organization are refused at login,
    at token refresh and on every request. The platform Super Admin has none."""
    if user.organization_id is None:
        return
    org = db.get(Organization, user.organization_id)
    if org is None or org.status != OrganizationStatus.ACTIVE:
        raise ForbiddenError(ORGANIZATION_SUSPENDED_MESSAGE, code="ORGANIZATION_SUSPENDED")


def _extract_bearer(request: Request) -> str | None:
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        return auth[7:]
    return None


def _get_current_user_base(
    request: Request,
    db: Session,
    settings: Settings,
    *,
    touch: bool = True,
) -> User:
    """Decode access token, enforce inactivity timeout, touch session. Raises AuthenticationError.

    touch=False is for polling endpoints (EP-20): they check the timeout but do not
    count as activity, so an open status page does not keep a session alive."""
    raw_token = _extract_bearer(request)
    if not raw_token:
        raise AuthenticationError("Missing authorization token.")

    try:
        payload = decode_access_token(raw_token, settings)
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Access token has expired.", code="TOKEN_EXPIRED") from exc
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid access token.") from exc

    user_id = uuid.UUID(payload["sub"])
    org_id = uuid.UUID(payload["org"]) if payload["org"] else None  # None: platform admin
    session_id_str = payload.get("sid")

    user_repo = UserRepository(db)
    user = user_repo.get_by_id_unscoped(user_id)
    if user is None or user.organization_id != org_id:
        raise AuthenticationError("User not found.")
    if user.status == UserStatus.DEACTIVATED:
        raise ForbiddenError("Your account has been deactivated.", code="ACCOUNT_INACTIVE")
    ensure_organization_active(db, user)

    # NFR-SEC-14: inactivity timeout via session last_used_at
    if session_id_str:
        session_id = uuid.UUID(session_id_str)
        token_repo = AuthTokenRepository(db)
        last_used = token_repo.get_session_last_used(session_id, org_id)
        if last_used is not None:
            elapsed = (datetime.now(UTC) - ensure_utc(last_used)).total_seconds()
            if elapsed > settings.inactivity_timeout_minutes * 60:
                token_repo.revoke_session(session_id, org_id)
                db.commit()
                raise AuthenticationError(
                    "Your session has expired due to inactivity. Please sign in again.",
                    code="SESSION_EXPIRED",
                )
            if touch:  # throttled
                token_repo.touch_session(
                    session_id, org_id, settings.inactivity_touch_interval_seconds
                )
                db.commit()

    return user


def require_auth(*, touch: bool = True):
    """FastAPI dependency: authenticated user of any role. touch=False for polling
    (the notification bell), which must not keep an idle session alive."""

    def _dep(
        request: Request,
        db: Session = Depends(get_db),
        settings: Settings = Depends(get_settings),
    ) -> User:
        return _get_current_user_base(request, db, settings, touch=touch)

    return _dep


def require_role(*roles: UserRole):
    """FastAPI dependency: authenticated user whose role is one of `roles`."""
    role_set = frozenset(roles)

    def _dep(
        request: Request,
        db: Session = Depends(get_db),
        settings: Settings = Depends(get_settings),
    ) -> User:
        user = _get_current_user_base(request, db, settings)
        if user.role not in role_set:
            raise ForbiddenError(
                f"This action requires one of the following roles: "
                f"{', '.join(r.value for r in roles)}."
            )
        return user

    return _dep


def require_meeting_access(*, touch: bool = True):
    """BR-07: Super Admin must never read meeting content.

    Per SRS Table 15, HR_MANAGER may read meetings they participated in;
    per-meeting participation checks are enforced in the meeting service (B-02).
    """

    def _dep(
        request: Request,
        db: Session = Depends(get_db),
        settings: Settings = Depends(get_settings),
    ) -> User:
        user = _get_current_user_base(request, db, settings, touch=touch)
        if user.role == UserRole.SUPER_ADMIN:
            raise ForbiddenError(
                "Super Admins manage the system but cannot read meeting content (BR-07).",
                code="FORBIDDEN_MEETING_CONTENT",
            )
        return user

    return _dep


def require_super_admin():
    """The platform Super Admin only (EP-43 to EP-48, docs/ISSUES.md #23)."""
    return require_role(UserRole.SUPER_ADMIN)
