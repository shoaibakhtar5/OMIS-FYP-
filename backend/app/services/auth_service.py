"""Auth service: register org, login with lockout, token issuance, refresh, logout, password reset.

References: UC-01 to UC-06, FR-UM-01 to FR-UM-06, NFR-SEC-02/03/10/14, BR-07, DBR-07.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import AuditAction, TokenPurpose, UserRole, UserStatus
from app.core.exceptions import (
    AccountLockedError,
    AuthenticationError,
    BadRequestError,
    ConflictError,
    ForbiddenError,
)
from app.core.logging import get_logger
from app.core.security import (
    create_access_token,
    ensure_utc,
    generate_opaque_token,
    hash_password,
    verify_password,
)
from app.models.tenant import Organization, User
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.auth_token_repository import AuthTokenRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.user_repository import UserRepository

logger = get_logger(__name__)

# EP-06 contract code for a used, expired or unknown reset/invitation link (UI-02).
LINK_INVALID_MESSAGE = (
    "This link is invalid, has expired or has already been used. Please ask for a new link."
)


def _build_token_pair(
    user: User,
    org: Organization,
    settings: Settings,
    db: Session,
) -> tuple[str, str, int, uuid.UUID]:
    """Issue a fresh (access_token, refresh_token, expires_in, session_id) tuple."""
    session_id = uuid.uuid4()
    now = datetime.now(UTC)
    access_token = create_access_token(
        user_id=user.id,
        organization_id=user.organization_id,
        role=user.role,
        session_id=session_id,
        settings=settings,
        now=now,
    )
    raw_refresh = generate_opaque_token()
    expires_at = now + timedelta(days=settings.refresh_token_days)
    token_repo = AuthTokenRepository(db)
    token_repo.create(
        org_id=user.organization_id,
        user_id=user.id,
        purpose=TokenPurpose.REFRESH,
        raw_token=raw_refresh,
        expires_at=expires_at,
        session_id=session_id,
    )
    # Initialise last_used_at so inactivity timer starts immediately
    token_repo.touch_session(session_id, user.organization_id, 0)
    expires_in = settings.access_token_minutes * 60
    return access_token, raw_refresh, expires_in, session_id


class AuthService:
    def __init__(self, db: Session, settings: Settings) -> None:
        self._db = db
        self._settings = settings
        self._users = UserRepository(db)
        self._tokens = AuthTokenRepository(db)
        self._orgs = OrganizationRepository(db)
        self._audit = AuditEventRepository(db)

    # ---- EP-01: register organization (UC-01, FR-UM-01) -------------------

    def register_organization(
        self,
        *,
        org_name: str,
        admin_name: str,
        admin_email: str,
        admin_password: str,
    ) -> tuple[User, Organization, str, str, int]:
        """Create tenant org + Super Admin. Returns (user, org, access_token, refresh_token, expires_in)."""
        existing = self._users.get_by_email(admin_email)
        if existing:
            raise ConflictError(
                "An account with this email address already exists.", code="EMAIL_TAKEN"
            )
        org = self._orgs.create(name=org_name)
        admin = self._users.create(
            org_id=org.id,
            name=admin_name,
            email=admin_email,
            role=UserRole.SUPER_ADMIN,
            status=UserStatus.ACTIVE,
            password_hash=hash_password(admin_password),
        )
        self._audit.append(
            org_id=org.id,
            actor_id=admin.id,
            action=AuditAction.ORGANIZATION_CREATED,
            object_type="organization",
            object_id=str(org.id),
            object_label=org_name,
        )
        self._audit.append(
            org_id=org.id,
            actor_id=admin.id,
            action=AuditAction.USER_INVITED,
            object_type="user",
            object_id=str(admin.id),
            object_label=admin_name,
            details={"role": UserRole.SUPER_ADMIN},
        )
        access_token, raw_refresh, expires_in, _ = _build_token_pair(
            admin, org, self._settings, self._db
        )
        self._db.commit()
        return admin, org, access_token, raw_refresh, expires_in

    # ---- EP-02: login (UC-02, FR-UM-02/03/04, NFR-SEC-10) -----------------

    def login(
        self,
        *,
        email: str,
        password: str,
        client_ip: str = "unknown",
    ) -> tuple[User, str, str, int]:
        """Authenticate user. Returns (user, access_token, refresh_token, expires_in)."""
        user = self._users.get_by_email(email)

        if user is None:
            # FR-UM-16 / ISSUES.md: unknown email → app log only, not audit_events
            logger.warning(
                "Login failed: unknown email",
                extra={"extra_data": {"client_ip": client_ip}},
            )
            raise AuthenticationError(
                "Invalid email address or password.", code="INVALID_CREDENTIALS"
            )

        # FR-UM-04: account lockout check
        now = datetime.now(UTC)
        if user.locked_until and ensure_utc(user.locked_until) > now:
            locked_until_str = ensure_utc(user.locked_until).isoformat()
            raise AccountLockedError(
                f"Your account is temporarily locked. Please try again after {locked_until_str}.",
                locked_until=locked_until_str,
            )

        # FR-UM-03: verify password BEFORE checking deactivated status so wrong passwords
        # always receive INVALID_CREDENTIALS and never leak deactivation state
        if not verify_password(password, user.password_hash):
            new_count = user.failed_login_count + 1
            lock_until = None
            if new_count >= self._settings.login_max_failed_attempts:
                lock_until = now + timedelta(minutes=self._settings.login_lockout_minutes)
            self._users.update(
                user,
                failed_login_count=new_count,
                locked_until=lock_until,
            )
            self._audit.append(
                org_id=user.organization_id,
                actor_id=user.id,
                action=AuditAction.LOGIN_FAILED,
                object_type="user",
                object_id=str(user.id),
                object_label=user.name,
                details={"attempt": new_count, "client_ip": client_ip},
            )
            self._db.commit()
            if lock_until:
                locked_until_str = lock_until.isoformat()
                raise AccountLockedError(
                    f"Too many failed login attempts. Account locked until "
                    f"{locked_until_str}. Please try again later.",
                    locked_until=locked_until_str,
                )
            raise AuthenticationError(
                "Invalid email address or password.", code="INVALID_CREDENTIALS"
            )

        if user.status == UserStatus.DEACTIVATED:
            raise ForbiddenError("Your account has been deactivated.", code="ACCOUNT_INACTIVE")

        # Successful login
        self._users.update(user, failed_login_count=0, locked_until=None, last_login_at=now)
        org = self._orgs.get_by_id(user.organization_id)
        self._audit.append(
            org_id=user.organization_id,
            actor_id=user.id,
            action=AuditAction.LOGIN_SUCCEEDED,
            object_type="user",
            object_id=str(user.id),
            object_label=user.name,
        )
        access_token, raw_refresh, expires_in, _ = _build_token_pair(
            user, org, self._settings, self._db
        )
        self._db.commit()
        return user, access_token, raw_refresh, expires_in

    # ---- EP-03: refresh (NFR-SEC-03) ---------------------------------------

    def refresh_tokens(self, *, raw_refresh: str) -> tuple[User, str, str, int]:
        """Rotate refresh token. Returns (user, access_token, new_refresh_token, expires_in)."""
        token_row = self._tokens.get_by_raw_token(raw_refresh, TokenPurpose.REFRESH)

        if token_row is None:
            raise AuthenticationError(
                "Refresh token is invalid or has expired.", code="TOKEN_EXPIRED"
            )

        # Detect if the token was already used or revoked → revoke entire session as a precaution
        if token_row.revoked_at is not None or token_row.used_at is not None:
            if token_row.session_id:
                self._tokens.revoke_session(token_row.session_id, token_row.organization_id)
            self._db.commit()
            raise AuthenticationError(
                "Refresh token has already been used. All sessions have been revoked for security.",
                code="TOKEN_REUSE_DETECTED",
            )

        now = datetime.now(UTC)
        if ensure_utc(token_row.expires_at) <= now:
            raise AuthenticationError(
                "Refresh token is invalid or has expired.", code="TOKEN_EXPIRED"
            )

        # Mark current token as used and revoked
        token_row.used_at = now
        token_row.revoked_at = now
        self._db.flush()

        user = self._users.get_by_id_unscoped(token_row.user_id)
        if user is None or user.status == UserStatus.DEACTIVATED:
            raise AuthenticationError("User account not found or deactivated.")

        # Issue fresh pair with same session_id and preserve last_used_at (NFR-SEC-14:
        # token refresh must NOT reset the inactivity clock; only real requests do).
        new_session_id = token_row.session_id or uuid.uuid4()
        access_token = create_access_token(
            user_id=user.id,
            organization_id=user.organization_id,
            role=user.role,
            session_id=new_session_id,
            settings=self._settings,
            now=now,
        )
        raw_new_refresh = generate_opaque_token()
        new_expires_at = now + timedelta(days=self._settings.refresh_token_days)
        self._tokens.create(
            org_id=user.organization_id,
            user_id=user.id,
            purpose=TokenPurpose.REFRESH,
            raw_token=raw_new_refresh,
            expires_at=new_expires_at,
            session_id=new_session_id,
            last_used_at=token_row.last_used_at,
        )
        self._db.commit()
        expires_in = self._settings.access_token_minutes * 60
        return user, access_token, raw_new_refresh, expires_in

    # ---- EP-04: logout (UC-02, FR-UM-05) -----------------------------------

    def logout(self, *, user: User, raw_refresh: str | None = None) -> None:
        """Revoke refresh token and session (NFR-SEC-03)."""
        if raw_refresh:
            token_row = self._tokens.get_valid(raw_refresh, TokenPurpose.REFRESH)
            if token_row and token_row.user_id == user.id:
                if token_row.session_id:
                    self._tokens.revoke_session(token_row.session_id, user.organization_id)
                else:
                    self._tokens.revoke(token_row)
        self._audit.append(
            org_id=user.organization_id,
            actor_id=user.id,
            action="logout",
            object_type="user",
            object_id=str(user.id),
            object_label=user.name,
        )
        self._db.commit()

    # ---- EP-05: password reset request (UC-03, FR-UM-06) -------------------

    def request_password_reset(self, *, email: str) -> str | None:
        """Create a reset token. Returns raw token if user exists, None otherwise.

        FR-UM-06: always return 204 to the caller (no user enumeration).
        """
        user = self._users.get_by_email(email)
        if user is None or user.status == UserStatus.DEACTIVATED:
            return None
        raw_token = generate_opaque_token()
        expires_at = datetime.now(UTC) + timedelta(minutes=self._settings.password_reset_minutes)
        # Revoke any existing reset tokens for this user
        self._tokens.revoke_all_for_user(user.id, user.organization_id, TokenPurpose.PASSWORD_RESET)
        self._tokens.create(
            org_id=user.organization_id,
            user_id=user.id,
            purpose=TokenPurpose.PASSWORD_RESET,
            raw_token=raw_token,
            expires_at=expires_at,
        )
        self._audit.append(
            org_id=user.organization_id,
            actor_id=user.id,
            action="password_reset_requested",
            object_type="user",
            object_id=str(user.id),
            object_label=user.name,
        )
        self._db.commit()
        return raw_token

    # ---- EP-06: confirm password reset (UC-03, UC-04) ----------------------

    def confirm_password_reset(self, *, raw_token: str, new_password: str) -> None:
        """Set new password from a reset or invitation token (single-use)."""
        # Check both reset and invitation purposes
        token_row = self._tokens.get_valid(raw_token, TokenPurpose.PASSWORD_RESET)
        if token_row is None:
            token_row = self._tokens.get_valid(raw_token, TokenPurpose.INVITATION)
        if token_row is None:
            raise BadRequestError(LINK_INVALID_MESSAGE, code="LINK_INVALID")
        user = self._users.get_by_id_unscoped(token_row.user_id)
        if user is None:
            raise BadRequestError(LINK_INVALID_MESSAGE, code="LINK_INVALID")

        self._users.update(
            user,
            password_hash=hash_password(new_password),
            status=UserStatus.ACTIVE,
        )
        self._tokens.revoke(token_row)
        # Revoke all existing refresh tokens on password change (NFR-SEC-03)
        self._tokens.revoke_all_for_user(user.id, user.organization_id, TokenPurpose.REFRESH)
        self._audit.append(
            org_id=user.organization_id,
            actor_id=user.id,
            action="password_changed",
            object_type="user",
            object_id=str(user.id),
            object_label=user.name,
        )
        self._db.commit()
