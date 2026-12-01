"""API tests for user endpoints EP-07 to EP-11 and RBAC / BR-07 matrix."""

import uuid

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.core.authorization import require_meeting_access
from app.core.config import get_settings
from app.core.database import get_db
from app.core.enums import UserRole, UserStatus
from app.core.exceptions import register_exception_handlers
from app.models.tenant import User
from tests.conftest import _create_org_and_admin, _create_user

BASE = "/api/v1/users"

NON_SUPER_ADMIN_ROLES = [
    UserRole.CEO,
    UserRole.PROJECT_MANAGER,
    UserRole.EMPLOYEE,
    UserRole.HR_MANAGER,
    UserRole.MARKETING_MANAGER,
]

ALL_ROLES = [UserRole.SUPER_ADMIN, *NON_SUPER_ADMIN_ROLES]

DIRECTORY_ALLOWED_ROLES = [
    UserRole.CEO,
    UserRole.PROJECT_MANAGER,
    UserRole.HR_MANAGER,
    UserRole.MARKETING_MANAGER,
]

DIRECTORY_FORBIDDEN_ROLES = [
    UserRole.SUPER_ADMIN,
    UserRole.EMPLOYEE,
]


# ---------------------------------------------------------------------------
# EP-07: GET /api/v1/users & POST /api/v1/users
# ---------------------------------------------------------------------------


def test_list_users_super_admin_200(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    resp = client.get(BASE, headers={"Authorization": f"Bearer {access_token}"})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "items" in data
    assert data["total"] >= 1
    assert data["page"] == 1


@pytest.mark.parametrize("role", NON_SUPER_ADMIN_ROLES)
def test_list_users_non_super_admin_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    _user, token = _create_user(db, settings, org.id, role)
    resp = client.get(BASE, headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 403


def test_create_user_super_admin_201(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    email = f"invited-{uuid.uuid4().hex[:6]}@testcorp.com"
    resp = client.post(
        BASE,
        json={
            "name": "Invited User",
            "email": email,
            "role": "EMPLOYEE",
            "department": "Engineering",
        },
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["user"]["email"] == email
    assert data["user"]["status"] == "INVITED"
    assert "passwordLink" in data
    assert data["passwordLink"]["link"] is not None


@pytest.mark.parametrize("role", NON_SUPER_ADMIN_ROLES)
def test_create_user_forbidden_for_non_super_admin_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    _user, token = _create_user(db, settings, org.id, role)
    resp = client.post(
        BASE,
        json={
            "name": "Blocked Invite",
            "email": f"blocked-{uuid.uuid4().hex[:6]}@testcorp.com",
            "role": "EMPLOYEE",
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 403


def test_create_user_super_admin_role_rejected_422(client, org_and_admin):
    """FR-UM-08: Super Admin cannot be created via EP-07."""
    _org, _admin, access_token, _rt = org_and_admin
    resp = client.post(
        BASE,
        json={
            "name": "Second Admin",
            "email": f"admin2-{uuid.uuid4().hex[:6]}@testcorp.com",
            "role": "SUPER_ADMIN",
        },
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 422


def test_create_user_duplicate_409(client, org_and_admin):
    _org, admin, access_token, _rt = org_and_admin
    resp = client.post(
        BASE,
        json={
            "name": "Duplicate",
            "email": admin.email,
            "role": "EMPLOYEE",
        },
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 409
    assert resp.json()["code"] == "EMAIL_TAKEN"


# ---------------------------------------------------------------------------
# EP-08: PATCH /api/v1/users/{user_id}
# ---------------------------------------------------------------------------


def test_update_user_super_admin_200(client, db, settings):
    org, _admin, access_token, _rt = _create_org_and_admin(db, settings)
    target, _tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)

    resp = client.patch(
        f"{BASE}/{target.id}",
        json={"role": "PROJECT_MANAGER", "department": "Product"},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["role"] == "PROJECT_MANAGER"
    assert data["department"] == "Product"


@pytest.mark.parametrize("role", NON_SUPER_ADMIN_ROLES)
def test_update_user_non_super_admin_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    target, _t_tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    _caller, token = _create_user(db, settings, org.id, role)

    resp = client.patch(
        f"{BASE}/{target.id}",
        json={"department": "Sales"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 403


def test_update_user_last_super_admin_forbidden_403(client, org_and_admin):
    """BR-14: Cannot deactivate the last active Super Admin."""
    _org, admin, access_token, _rt = org_and_admin
    resp = client.patch(
        f"{BASE}/{admin.id}",
        json={"status": UserStatus.DEACTIVATED.value},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 403
    assert resp.json()["code"] == "LAST_SUPER_ADMIN"


# ---------------------------------------------------------------------------
# EP-09: POST /api/v1/users/{user_id}/password-link
# ---------------------------------------------------------------------------


def test_issue_password_link_super_admin_200(client, db, settings):
    org, _admin, access_token, _rt = _create_org_and_admin(db, settings)
    target, _tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)

    resp = client.post(
        f"{BASE}/{target.id}/password-link",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "link" in data
    assert "expiresAt" in data
    assert "emailSent" in data
    assert data["link"] is not None


@pytest.mark.parametrize("role", NON_SUPER_ADMIN_ROLES)
def test_issue_password_link_non_super_admin_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    target, _t_tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    _caller, token = _create_user(db, settings, org.id, role)

    resp = client.post(
        f"{BASE}/{target.id}/password-link",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# EP-10: GET /api/v1/users/directory
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", DIRECTORY_ALLOWED_ROLES)
def test_user_directory_manager_roles_200(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    _caller, token = _create_user(db, settings, org.id, role)

    resp = client.get(f"{BASE}/directory", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200, resp.text
    assert isinstance(resp.json(), list)


@pytest.mark.parametrize("role", DIRECTORY_FORBIDDEN_ROLES)
def test_user_directory_forbidden_roles_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    if role == UserRole.SUPER_ADMIN:
        token = _at
    else:
        _caller, token = _create_user(db, settings, org.id, role)

    resp = client.get(f"{BASE}/directory", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# EP-11: GET /api/v1/users/me & PATCH /api/v1/users/me
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ALL_ROLES)
def test_get_profile_all_roles_200(client, db, settings, role):
    org, admin, admin_token, _rt = _create_org_and_admin(db, settings)
    if role == UserRole.SUPER_ADMIN:
        user, token = admin, admin_token
    else:
        user, token = _create_user(db, settings, org.id, role)

    resp = client.get(f"{BASE}/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["id"] == str(user.id)
    assert data["orgId"] == str(org.id)
    assert data["role"] == role.value


def test_update_profile_name_change_200(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    resp = client.patch(
        f"{BASE}/me",
        json={"name": "Updated Admin Name"},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Updated Admin Name"


def test_update_profile_password_change_requires_current(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    resp = client.patch(
        f"{BASE}/me",
        json={"newPassword": "NewPassword123!"},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# BR-07: Super Admin must never read meeting content
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ALL_ROLES)
def test_br07_meeting_content_guard(db, settings, role):
    """BR-07: Super Admin is blocked with 403 FORBIDDEN_MEETING_CONTENT; other roles pass."""
    probe_app = FastAPI()
    register_exception_handlers(probe_app)
    probe_app.dependency_overrides[get_db] = lambda: db
    probe_app.dependency_overrides[get_settings] = lambda: settings

    @probe_app.get("/api/v1/meetings")
    def _dummy_meetings(user: User = Depends(require_meeting_access())):
        return {"role": user.role.value}

    org, _admin, admin_token, _rt = _create_org_and_admin(db, settings)
    if role == UserRole.SUPER_ADMIN:
        token = admin_token
    else:
        _user, token = _create_user(db, settings, org.id, role)

    with TestClient(probe_app) as probe_client:
        resp = probe_client.get(
            "/api/v1/meetings",
            headers={"Authorization": f"Bearer {token}"},
        )

    if role == UserRole.SUPER_ADMIN:
        assert resp.status_code == 403
        assert resp.json()["code"] == "FORBIDDEN_MEETING_CONTENT"
    else:
        assert resp.status_code == 200
