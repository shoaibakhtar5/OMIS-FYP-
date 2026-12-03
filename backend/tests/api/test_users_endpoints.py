"""API tests for user endpoints EP-07 to EP-11 and RBAC / BR-07 matrix.

docs/ISSUES.md #23: the CEO and the HR Manager manage users (EP-07 to EP-09); only
the CEO manages CEO accounts (CEO_ONLY); nobody changes their own role or status
(OWN_ACCOUNT). The platform Super Admin belongs to no organization.
"""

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
from tests.conftest import _create_org_and_admin, _create_platform_admin, _create_user

BASE = "/api/v1/users"

ORGANIZATION_ROLES = [
    UserRole.CEO,
    UserRole.PROJECT_MANAGER,
    UserRole.EMPLOYEE,
    UserRole.HR_MANAGER,
    UserRole.MARKETING_MANAGER,
]

ALL_ROLES = [UserRole.SUPER_ADMIN, *ORGANIZATION_ROLES]

USER_ADMIN_ROLES = [UserRole.CEO, UserRole.HR_MANAGER]

# Organization roles that do not manage users
NOT_USER_ADMIN_ROLES = [UserRole.PROJECT_MANAGER, UserRole.EMPLOYEE, UserRole.MARKETING_MANAGER]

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


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _caller(db, settings, org, role: UserRole) -> tuple[User, str]:
    """A user of `org` with `role`; the platform Super Admin for SUPER_ADMIN."""
    if role == UserRole.SUPER_ADMIN:
        return _create_platform_admin(db, settings)
    return _create_user(db, settings, org.id, role)


def _invite(client, token, role: str = "EMPLOYEE"):
    return client.post(
        BASE,
        json={
            "name": "Invited User",
            "email": f"invited-{uuid.uuid4().hex[:6]}@testcorp.com",
            "role": role,
            "department": "Engineering",
        },
        headers=_auth(token),
    )


# ---------------------------------------------------------------------------
# EP-07: GET /api/v1/users & POST /api/v1/users
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", USER_ADMIN_ROLES)
def test_ceo_and_hr_list_and_create_users(client, db, settings, role):
    org, _ceo, _at, _rt = _create_org_and_admin(db, settings)
    _user, token = _caller(db, settings, org, role)

    resp = client.get(BASE, headers=_auth(token))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["total"] >= 2 and data["page"] == 1
    assert {u["orgId"] for u in data["items"]} == {str(org.id)}  # own organization only

    resp = _invite(client, token)
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["user"]["status"] == "INVITED"
    assert data["user"]["orgId"] == str(org.id)
    assert data["passwordLink"]["link"] is not None


@pytest.mark.parametrize("role", [*NOT_USER_ADMIN_ROLES, UserRole.SUPER_ADMIN])
def test_other_roles_and_the_platform_admin_cannot_manage_users(client, db, settings, role):
    org, _ceo, _at, _rt = _create_org_and_admin(db, settings)
    target, _ = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    _user, token = _caller(db, settings, org, role)

    assert client.get(BASE, headers=_auth(token)).status_code == 403
    assert _invite(client, token).status_code == 403
    resp = client.patch(f"{BASE}/{target.id}", json={"department": "Sales"}, headers=_auth(token))
    assert resp.status_code == 403
    assert client.post(f"{BASE}/{target.id}/password-link", headers=_auth(token)).status_code == 403


def test_create_user_super_admin_role_rejected_400(client, org_and_admin):
    """Accounts of an organization never get the platform role."""
    _org, _admin, access_token, _rt = org_and_admin
    resp = _invite(client, access_token, role="SUPER_ADMIN")
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_ROLE")


def test_create_user_duplicate_409(client, org_and_admin):
    _org, admin, access_token, _rt = org_and_admin
    resp = client.post(
        BASE,
        json={"name": "Duplicate", "email": admin.email, "role": "EMPLOYEE"},
        headers=_auth(access_token),
    )
    assert resp.status_code == 409
    assert resp.json()["code"] == "EMAIL_TAKEN"


def test_only_the_ceo_creates_ceo_accounts(client, db, settings):
    org, _ceo, ceo_token, _rt = _create_org_and_admin(db, settings)
    _hr, hr_token = _create_user(db, settings, org.id, UserRole.HR_MANAGER)

    resp = _invite(client, hr_token, role="CEO")
    assert (resp.status_code, resp.json()["code"]) == (403, "CEO_ONLY")
    assert _invite(client, ceo_token, role="CEO").status_code == 201


# ---------------------------------------------------------------------------
# EP-08: PATCH /api/v1/users/{user_id}
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", USER_ADMIN_ROLES)
def test_update_user_200(client, db, settings, role):
    org, _ceo, _at, _rt = _create_org_and_admin(db, settings)
    target, _tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    _caller_user, token = _caller(db, settings, org, role)

    resp = client.patch(
        f"{BASE}/{target.id}",
        json={"role": "PROJECT_MANAGER", "department": "Product"},
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    assert (resp.json()["role"], resp.json()["department"]) == ("PROJECT_MANAGER", "Product")


def test_hr_cannot_touch_ceo_accounts_or_give_the_ceo_role(client, db, settings):
    org, ceo, _ceo_token, _rt = _create_org_and_admin(db, settings)
    target, _ = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    _hr, hr_token = _create_user(db, settings, org.id, UserRole.HR_MANAGER)

    for user_id, body in (
        (ceo.id, {"status": "DEACTIVATED"}),
        (ceo.id, {"department": "Board"}),
        (target.id, {"role": "CEO"}),
    ):
        resp = client.patch(f"{BASE}/{user_id}", json=body, headers=_auth(hr_token))
        assert (resp.status_code, resp.json()["code"]) == (403, "CEO_ONLY"), body
    resp = client.post(f"{BASE}/{ceo.id}/password-link", headers=_auth(hr_token))
    assert (resp.status_code, resp.json()["code"]) == (403, "CEO_ONLY")


def test_nobody_changes_their_own_role_or_status(client, db, settings):
    """So an organization always keeps an active CEO (LAST_SUPER_ADMIN is gone)."""
    org, ceo, ceo_token, _rt = _create_org_and_admin(db, settings)
    for body in ({"status": "DEACTIVATED"}, {"role": "EMPLOYEE"}):
        resp = client.patch(f"{BASE}/{ceo.id}", json=body, headers=_auth(ceo_token))
        assert (resp.status_code, resp.json()["code"]) == (400, "OWN_ACCOUNT"), body
    # The own name and department, and the unchanged role, are fine.
    resp = client.patch(
        f"{BASE}/{ceo.id}",
        json={"department": "Board", "role": "CEO", "status": "ACTIVE"},
        headers=_auth(ceo_token),
    )
    assert resp.status_code == 200, resp.text


def test_the_ceo_manages_another_ceo_account(client, db, settings):
    org, _ceo, ceo_token, _rt = _create_org_and_admin(db, settings)
    other_ceo, _ = _create_user(db, settings, org.id, UserRole.CEO)
    resp = client.patch(
        f"{BASE}/{other_ceo.id}",
        json={"status": UserStatus.DEACTIVATED.value},
        headers=_auth(ceo_token),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "DEACTIVATED"


def test_update_user_platform_role_rejected_400(client, db, settings):
    org, _ceo, ceo_token, _rt = _create_org_and_admin(db, settings)
    target, _ = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    resp = client.patch(
        f"{BASE}/{target.id}", json={"role": "SUPER_ADMIN"}, headers=_auth(ceo_token)
    )
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_ROLE")


def test_lists_default_to_20_per_page(client, org_and_admin):
    """openapi PageSize: default 20."""
    _org, _ceo, token, _rt = org_and_admin
    assert client.get(BASE, headers=_auth(token)).json()["pageSize"] == 20


# ---------------------------------------------------------------------------
# EP-09: POST /api/v1/users/{user_id}/password-link
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", USER_ADMIN_ROLES)
def test_issue_password_link_200(client, db, settings, role):
    org, _ceo, _at, _rt = _create_org_and_admin(db, settings)
    target, _tok = _create_user(db, settings, org.id, UserRole.EMPLOYEE)
    _caller_user, token = _caller(db, settings, org, role)

    resp = client.post(f"{BASE}/{target.id}/password-link", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert {"link", "expiresAt", "emailSent"} <= set(data)
    assert data["link"] is not None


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
    _user, token = _caller(db, settings, org, role)

    resp = client.get(f"{BASE}/directory", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# EP-11: GET /api/v1/users/me & PATCH /api/v1/users/me
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ALL_ROLES)
def test_get_profile_all_roles_200(client, db, settings, role):
    org, _admin, _admin_token, _rt = _create_org_and_admin(db, settings)
    user, token = _caller(db, settings, org, role)

    resp = client.get(f"{BASE}/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["id"] == str(user.id)
    assert data["role"] == role.value
    if role == UserRole.SUPER_ADMIN:  # the platform owner belongs to no organization
        assert (data["orgId"], data["organizationName"], data["consentText"]) == (None, None, None)
    else:
        assert (data["orgId"], data["organizationName"]) == (str(org.id), org.name)
        assert data["consentText"] == ""


def test_profile_shows_the_own_organizations_recording_notice(client, db, settings):
    # ISSUES #25: every member sees the notice, though only the CEO reads the settings.
    org, _admin, _admin_token, _rt = _create_org_and_admin(db, settings)
    org.consent_text = "Meetings are recorded for internal use."
    other_org, _other_admin, _t, _r = _create_org_and_admin(db, settings)
    other_org.consent_text = "Another organization's notice."
    db.flush()
    _user, token = _caller(db, settings, org, UserRole.EMPLOYEE)

    resp = client.get(f"{BASE}/me", headers={"Authorization": f"Bearer {token}"})

    assert resp.status_code == 200, resp.text
    assert resp.json()["consentText"] == "Meetings are recorded for internal use."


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

    org, _admin, _admin_token, _rt = _create_org_and_admin(db, settings)
    _user, token = _caller(db, settings, org, role)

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
