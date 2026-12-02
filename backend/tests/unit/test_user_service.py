"""Unit tests for UserService (UC-04/05, FR-UM-07 to FR-UM-14, DBR-02, docs/ISSUES.md #23)."""

import uuid

import pytest

from app.core.enums import TokenPurpose, UserRole, UserStatus
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
)
from app.repositories.auth_token_repository import AuthTokenRepository
from app.services.user_service import UserService
from tests.conftest import _create_org_and_admin, _create_user

# ---------------------------------------------------------------------------
# EP-07: create user
# ---------------------------------------------------------------------------


def test_create_user_returns_invitation_token(db, settings):
    """FR-UM-10: create_user returns a valid invitation token."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    new_user, raw_token, expires_at = svc.create_user(
        actor=admin,
        name="New Employee",
        email=f"emp-{uuid.uuid4().hex[:6]}@corp.com",
        role=UserRole.EMPLOYEE,
        department="Engineering",
    )
    assert new_user.status == UserStatus.INVITED
    assert new_user.organization_id == org.id
    assert raw_token is not None
    assert len(raw_token) > 20  # opaque token is long


def test_create_user_duplicate_email_raises_conflict(db, settings):
    """FR-UM-07: Duplicate email must raise ConflictError."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    email = f"dup-{uuid.uuid4().hex[:6]}@corp.com"
    svc.create_user(actor=admin, name="Alice", email=email, role=UserRole.EMPLOYEE, department=None)
    with pytest.raises(ConflictError) as exc_info:
        svc.create_user(
            actor=admin, name="Alice2", email=email, role=UserRole.EMPLOYEE, department=None
        )
    assert exc_info.value.code == "EMAIL_TAKEN"


def test_create_user_org_id_matches_actor(db, settings):
    """DBR-02: Child row org_id must equal the actor's org_id (set by repo, not request)."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    new_user, _tok, _exp = svc.create_user(
        actor=admin,
        name="Bob",
        email=f"bob-{uuid.uuid4().hex[:6]}@corp.com",
        role=UserRole.EMPLOYEE,
        department=None,
    )
    assert new_user.organization_id == org.id


def test_child_row_org_id_cannot_differ_from_parent(db, settings):
    """DBR-02: auth_token.organization_id always matches its user.organization_id."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    new_user, raw_token, expires_at = svc.create_user(
        actor=admin,
        name="Carol",
        email=f"carol-{uuid.uuid4().hex[:6]}@corp.com",
        role=UserRole.EMPLOYEE,
        department=None,
    )
    # Find the invitation token
    token_repo = AuthTokenRepository(db)
    inv_token = token_repo.get_valid(raw_token, TokenPurpose.INVITATION)
    assert inv_token is not None
    assert inv_token.organization_id == new_user.organization_id == org.id


# ---------------------------------------------------------------------------
# EP-08: update user
# ---------------------------------------------------------------------------


def test_update_user_role(db, settings):
    """FR-UM-09: Super Admin can change a user's role."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    emp, _tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)

    updated = svc.update_user(
        actor=admin,
        target_id=emp.id,
        name=None,
        role=UserRole.CEO,
        department=None,
        status=None,
    )
    assert updated.role == UserRole.CEO


def _update(svc, actor, target_id, *, role=None, status=None, department=None):
    return svc.update_user(
        actor=actor, target_id=target_id, name=None, role=role, department=department, status=status
    )


def test_nobody_changes_their_own_role_or_status(db, settings):
    """docs/ISSUES.md #23: so an organization always keeps an active CEO."""
    _org, ceo, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    for change in ({"status": UserStatus.DEACTIVATED}, {"role": UserRole.EMPLOYEE}):
        with pytest.raises(BadRequestError) as exc_info:
            _update(svc, ceo, ceo.id, **change)
        assert exc_info.value.code == "OWN_ACCOUNT"


def test_hr_manages_users_but_not_ceo_accounts(db, settings):
    org, ceo, _at, _rt = _create_org_and_admin(db, settings)
    hr, _ = _create_user(db, settings, org.id, UserRole.HR_MANAGER)
    employee, _ = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    svc = UserService(db, settings)

    assert _update(svc, hr, employee.id, role=UserRole.MARKETING_MANAGER).role == (
        UserRole.MARKETING_MANAGER
    )
    for target_id, change in (
        (ceo.id, {"status": UserStatus.DEACTIVATED}),
        (employee.id, {"role": UserRole.CEO}),
    ):
        with pytest.raises(ForbiddenError) as exc_info:
            _update(svc, hr, target_id, **change)
        assert exc_info.value.code == "CEO_ONLY"
    with pytest.raises(ForbiddenError) as exc_info:
        svc.create_user(
            actor=hr, name="New CEO", email="ceo2@x.org", role=UserRole.CEO, department=None
        )
    assert exc_info.value.code == "CEO_ONLY"
    with pytest.raises(ForbiddenError) as exc_info:
        svc.issue_password_link(actor=hr, target_id=ceo.id)
    assert exc_info.value.code == "CEO_ONLY"


# ---------------------------------------------------------------------------
# EP-11: update profile
# ---------------------------------------------------------------------------


def test_update_profile_password_change_requires_current_password(db, settings):
    """FR-UM-14: Password change must include correct current_password."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    # Trying to change password with wrong current password
    with pytest.raises(BadRequestError) as exc_info:
        svc.update_profile(
            user=admin,
            name=None,
            department=None,
            current_password="WrongPassword1!",
            new_password="NewPass123!",
        )
    assert exc_info.value.code == "WRONG_PASSWORD"


def test_update_profile_password_change_with_correct_current_password(db, settings):
    """FR-UM-14: Password change succeeds with correct current_password."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    updated = svc.update_profile(
        user=admin,
        name=None,
        department="Leadership",
        current_password="Admin123!",
        new_password="NewAdmin456!",
    )
    assert updated.department == "Leadership"


def test_update_profile_name_change(db, settings):
    """FR-UM-14: Name can be updated without changing password."""
    org, admin, _at, _rt = _create_org_and_admin(db, settings)
    svc = UserService(db, settings)
    updated = svc.update_profile(
        user=admin,
        name="Admin Renamed",
        department=None,
        current_password=None,
        new_password=None,
    )
    assert updated.name == "Admin Renamed"
