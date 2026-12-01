"""Unit tests for AuthService (UC-01 to UC-06, FR-UM-01 to FR-UM-06, NFR-SEC-14).

Uses a real PostgreSQL test database (rollback after each test via conftest).
"""

import contextlib
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.core.enums import TokenPurpose, UserRole, UserStatus
from app.core.exceptions import (
    AccountLockedError,
    AuthenticationError,
    BadRequestError,
    ConflictError,
)
from app.services.auth_service import AuthService
from tests.conftest import _create_org_and_admin

# ---------------------------------------------------------------------------
# EP-01: register_organization
# ---------------------------------------------------------------------------


def test_register_organization_creates_org_and_super_admin(db, settings):
    """UC-01, FR-UM-01: Registering creates an org, a Super Admin, and tokens."""
    svc = AuthService(db, settings)
    admin, org, access_token, refresh_token, expires_in = svc.register_organization(
        org_name="Acme Corp",
        admin_name="Alice",
        admin_email=f"alice-{uuid.uuid4().hex[:6]}@acme.com",
        admin_password="Secure123!",
    )
    assert org.name == "Acme Corp"
    assert admin.role == UserRole.SUPER_ADMIN
    assert admin.status == UserStatus.ACTIVE
    assert access_token and refresh_token
    assert expires_in == settings.access_token_minutes * 60


def test_register_duplicate_email_raises_conflict(db, settings):
    """FR-UM-01: Duplicate email must raise ConflictError."""
    svc = AuthService(db, settings)
    email = f"dup-{uuid.uuid4().hex[:6]}@acme.com"
    svc.register_organization(
        org_name="Corp A",
        admin_name="Bob",
        admin_email=email,
        admin_password="Secure123!",
    )
    with pytest.raises(ConflictError) as exc_info:
        svc.register_organization(
            org_name="Corp B",
            admin_name="Bob",
            admin_email=email,
            admin_password="Secure123!",
        )
    assert exc_info.value.code == "EMAIL_TAKEN"


# ---------------------------------------------------------------------------
# EP-02: login
# ---------------------------------------------------------------------------


def test_login_success_returns_token_pair(db, settings):
    """UC-02, FR-UM-02: Valid credentials return (user, access_token, refresh, expires_in)."""
    email = f"login-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Login Corp",
        admin_name="Charlie",
        admin_email=email,
        admin_password="Login123!",
    )
    user, access, refresh, expires_in = svc.login(email=email, password="Login123!")
    assert user.email == email
    assert access and refresh
    assert expires_in > 0


def test_login_wrong_password_increments_counter(db, settings):
    """FR-UM-04: Failed login increments failed_login_count."""
    email = f"fail-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    admin, _org, _at, _rt, _exp = svc.register_organization(
        org_name="Fail Corp",
        admin_name="Dan",
        admin_email=email,
        admin_password="Right123!",
    )
    with pytest.raises(AuthenticationError):
        svc.login(email=email, password="Wrong999!")
    db.refresh(admin)
    assert admin.failed_login_count == 1


def test_login_lockout_after_5_failures(db, settings):
    """FR-UM-04: Account is locked after 5 consecutive failures."""
    email = f"lock-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Lock Corp",
        admin_name="Eve",
        admin_email=email,
        admin_password="Right123!",
    )
    for _ in range(settings.login_max_failed_attempts):
        with contextlib.suppress(AuthenticationError, AccountLockedError):
            svc.login(email=email, password="Wrong999!")

    with pytest.raises(AccountLockedError) as exc_info:
        svc.login(email=email, password="Wrong999!")
    assert exc_info.value.code == "ACCOUNT_LOCKED"


def test_login_locked_account_returns_locked_error(db, settings):
    """FR-UM-04: Correct password on locked account still returns locked error."""
    email = f"locked-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    admin, _org, _at, _rt, _exp = svc.register_organization(
        org_name="Locked Corp",
        admin_name="Frank",
        admin_email=email,
        admin_password="Right123!",
    )
    # Manually lock
    admin.locked_until = datetime.now(UTC) + timedelta(minutes=15)
    admin.failed_login_count = 5
    db.flush()

    with pytest.raises(AccountLockedError):
        svc.login(email=email, password="Right123!")


# ---------------------------------------------------------------------------
# EP-03: refresh_tokens
# ---------------------------------------------------------------------------


def test_refresh_tokens_rotates_token(db, settings):
    """NFR-SEC-03: Refresh token rotation returns a new refresh token."""
    email = f"refresh-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Refresh Corp",
        admin_name="Grace",
        admin_email=email,
        admin_password="Refresh123!",
    )
    _user, access1, refresh1, _exp = svc.login(email=email, password="Refresh123!")
    _user, access2, refresh2, _exp = svc.refresh_tokens(raw_refresh=refresh1)

    assert access2 != access1
    assert refresh2 != refresh1


def test_refresh_does_not_reset_last_used_at(db, settings):
    """NFR-SEC-14: Refreshing a token must preserve last_used_at (not reset idle clock)."""

    from app.core.security import ensure_utc
    from app.repositories.auth_token_repository import AuthTokenRepository

    email = f"idle-refresh-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Idle Refresh Corp",
        admin_name="Grace",
        admin_email=email,
        admin_password="Refresh123!",
    )
    user, _at, refresh1, _exp = svc.login(email=email, password="Refresh123!")

    old_time = datetime.now(UTC) - timedelta(minutes=10)
    token_repo = AuthTokenRepository(db)
    row1 = token_repo.get_by_raw_token(refresh1, TokenPurpose.REFRESH)
    assert row1 is not None
    row1.last_used_at = old_time
    db.flush()

    _user, _at2, refresh2, _exp2 = svc.refresh_tokens(raw_refresh=refresh1)
    row2 = token_repo.get_by_raw_token(refresh2, TokenPurpose.REFRESH)
    assert row2 is not None
    assert row2.last_used_at is not None
    assert abs((ensure_utc(row2.last_used_at) - old_time).total_seconds()) < 1


def test_refresh_revoked_token_raises(db, settings):
    """Using an already-revoked refresh token raises AuthenticationError."""
    email = f"revoked-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Revoked Corp",
        admin_name="Hank",
        admin_email=email,
        admin_password="Revoke123!",
    )
    _user, _at, refresh1, _exp = svc.login(email=email, password="Revoke123!")
    # Use it once
    svc.refresh_tokens(raw_refresh=refresh1)
    # Using again should raise (token reuse detection)
    with pytest.raises(AuthenticationError):
        svc.refresh_tokens(raw_refresh=refresh1)


def test_refresh_used_token_revokes_session(db, settings):
    """Presenting an already-used token revokes the whole session (token reuse attack)."""
    email = f"reuse-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Reuse Corp",
        admin_name="Ivy",
        admin_email=email,
        admin_password="Reuse123!",
    )
    _user, _at, refresh1, _exp = svc.login(email=email, password="Reuse123!")
    _user, _at, refresh2, _exp = svc.refresh_tokens(raw_refresh=refresh1)
    # Present used refresh1 again
    with pytest.raises(AuthenticationError) as exc_info:
        svc.refresh_tokens(raw_refresh=refresh1)
    assert exc_info.value.code == "TOKEN_REUSE_DETECTED"
    # The new refresh2 should also be revoked now
    with pytest.raises(AuthenticationError):
        svc.refresh_tokens(raw_refresh=refresh2)


# ---------------------------------------------------------------------------
# EP-04: logout
# ---------------------------------------------------------------------------


def test_logout_revokes_session(db, settings):
    """FR-UM-05: Logout revokes the refresh token."""
    email = f"logout-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Logout Corp",
        admin_name="Jack",
        admin_email=email,
        admin_password="Logout123!",
    )
    user, _at, refresh, _exp = svc.login(email=email, password="Logout123!")
    svc.logout(user=user, raw_refresh=refresh)
    # Using the refresh token after logout should fail
    with pytest.raises(AuthenticationError):
        svc.refresh_tokens(raw_refresh=refresh)


# ---------------------------------------------------------------------------
# EP-05: request_password_reset
# ---------------------------------------------------------------------------


def test_password_reset_request_returns_token_for_known_email(db, settings):
    """FR-UM-06: Returns a token for a known email."""
    email = f"reset-{uuid.uuid4().hex[:6]}@corp.com"
    svc = AuthService(db, settings)
    svc.register_organization(
        org_name="Reset Corp",
        admin_name="Kate",
        admin_email=email,
        admin_password="Reset123!",
    )
    token = svc.request_password_reset(email=email)
    assert token is not None


def test_password_reset_request_returns_none_for_unknown_email(db, settings):
    """FR-UM-06: Returns None for unknown email (no user enumeration)."""
    svc = AuthService(db, settings)
    result = svc.request_password_reset(email="nonexistent@nowhere.com")
    assert result is None


# ---------------------------------------------------------------------------
# EP-06: confirm_password_reset
# ---------------------------------------------------------------------------


def test_confirm_password_reset_activates_invited_user(db, settings):
    """UC-04: Confirming an invitation token activates an INVITED user."""
    from app.services.user_service import UserService
    from tests.conftest import _create_org_and_admin

    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    user_svc = UserService(db, settings)
    new_user, raw_inv_token, _exp = user_svc.create_user(
        actor=admin,
        name="New Employee",
        email=f"newstaff-{uuid.uuid4().hex[:6]}@corp.com",
        role=UserRole.EMPLOYEE,
        department=None,
    )
    assert new_user.status == UserStatus.INVITED

    auth_svc = AuthService(db, settings)
    auth_svc.confirm_password_reset(raw_token=raw_inv_token, new_password="NewPass123!")
    db.refresh(new_user)
    assert new_user.status == UserStatus.ACTIVE


def test_confirm_password_reset_invalid_token_raises(db, settings):
    """An invalid or already-used token raises BadRequestError."""
    svc = AuthService(db, settings)
    with pytest.raises(BadRequestError) as exc_info:
        svc.confirm_password_reset(raw_token="invalid-token-xyz", new_password="New123!")
    assert exc_info.value.code == "INVALID_TOKEN"


# ---------------------------------------------------------------------------
# NFR-SEC-14: inactivity timeout
# ---------------------------------------------------------------------------


def test_inactivity_timeout_revokes_session(db, settings):
    """NFR-SEC-14: Session older than inactivity_timeout_minutes is rejected."""
    org, admin, access_token, raw_refresh = _create_org_and_admin(db, settings)

    # Back-date last_used_at so it appears stale
    stale_time = datetime.now(UTC) - timedelta(minutes=settings.inactivity_timeout_minutes + 5)
    from sqlalchemy import select

    from app.models.tenant import AuthToken as AT

    row = db.scalar(
        select(AT).where(
            AT.organization_id == org.id,
            AT.user_id == admin.id,
            AT.purpose == TokenPurpose.REFRESH,
            AT.revoked_at.is_(None),
        )
    )
    assert row is not None
    row.last_used_at = stale_time
    db.flush()

    # Now try using the access token – the authorization dependency should reject it
    from starlette.requests import Request as StarletteRequest

    from app.core.authorization import _get_current_user_base

    # Simulate a request with the access token
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/v1/users",
        "headers": [(b"authorization", f"Bearer {access_token}".encode())],
    }
    request = StarletteRequest(scope)

    from app.core.exceptions import AuthenticationError as AuthErr

    with pytest.raises(AuthErr) as exc_info:
        _get_current_user_base(request, db, settings)
    assert exc_info.value.code == "SESSION_EXPIRED"
