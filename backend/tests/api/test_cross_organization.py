"""Cross-organization isolation tests (NFR-SEC-05, FR-UM-13, DD-05, S-06).

NFR-SEC-05: "Automated tests shall confirm that a user of one organization cannot
read or change data of another."

Every implemented endpoint that touches organization data is covered here:
EP-04, EP-07 to EP-13. Each test builds two organizations (A and B), acts as a user
of organization A, and checks that nothing of organization B is returned or changed.

EP-01, EP-02, EP-03, EP-05 and EP-06 are not covered: they are public, they act only
on the caller's own account or token, and none of them takes an organization or
another user's identifier as input.
"""

import uuid

from app.core.enums import TokenPurpose, UserRole, UserStatus
from app.core.security import create_access_token
from app.models.tenant import AuthToken, Organization, User
from app.models.workflow import AuditEvent
from tests.conftest import _create_org_and_admin, _create_user


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _two_orgs(db, settings):
    """Return (org_a, admin_a, token_a, org_b, admin_b, token_b, refresh_b)."""
    org_a, admin_a, token_a, _refresh_a = _create_org_and_admin(db, settings)
    org_b, admin_b, token_b, refresh_b = _create_org_and_admin(db, settings)
    return org_a, admin_a, token_a, org_b, admin_b, token_b, refresh_b


# ---------------------------------------------------------------------------
# Token level: an access token cannot be used against another organization
# ---------------------------------------------------------------------------


def test_token_with_other_org_claim_is_rejected(client, db, settings):
    """A token whose org claim does not match the user's organization is refused (401)."""
    _org_a, admin_a, _ta, org_b, _admin_b, _tb, _rb = _two_orgs(db, settings)
    forged = create_access_token(
        user_id=admin_a.id,
        organization_id=org_b.id,
        role=admin_a.role,
        session_id=uuid.uuid4(),
        settings=settings,
    )
    resp = client.get("/api/v1/users", headers=_auth(forged))
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# EP-04: POST /auth/logout
# ---------------------------------------------------------------------------


def test_logout_cannot_revoke_other_org_session(client, db, settings):
    """A user of A who sends B's refresh token does not end B's session."""
    _org_a, _admin_a, token_a, _org_b, admin_b, _tb, refresh_b = _two_orgs(db, settings)

    resp = client.post(
        "/api/v1/auth/logout", json={"refreshToken": refresh_b}, headers=_auth(token_a)
    )
    assert resp.status_code == 204

    rows = (
        db.query(AuthToken)
        .filter(AuthToken.user_id == admin_b.id, AuthToken.purpose == TokenPurpose.REFRESH)
        .all()
    )
    assert rows
    assert all(row.revoked_at is None for row in rows)


# ---------------------------------------------------------------------------
# EP-07: GET /users
# ---------------------------------------------------------------------------


def test_list_users_excludes_other_org(client, db, settings):
    org_a, _admin_a, token_a, org_b, admin_b, _tb, _rb = _two_orgs(db, settings)
    user_b, _ = _create_user(db, settings, org_b.id, UserRole.EMPLOYEE)

    resp = client.get("/api/v1/users?pageSize=100", headers=_auth(token_a))
    assert resp.status_code == 200, resp.text
    ids = {item["id"] for item in resp.json()["items"]}
    assert str(admin_b.id) not in ids
    assert str(user_b.id) not in ids
    assert ids  # A's own admin is listed
    for user_id in ids:
        assert db.get(User, uuid.UUID(user_id)).organization_id == org_a.id


# ---------------------------------------------------------------------------
# EP-08: PATCH /users/{id}
# ---------------------------------------------------------------------------


def test_update_user_of_other_org_404_and_unchanged(client, db, settings):
    _org_a, _admin_a, token_a, org_b, _admin_b, _tb, _rb = _two_orgs(db, settings)
    user_b, _ = _create_user(db, settings, org_b.id, UserRole.EMPLOYEE)

    resp = client.patch(
        f"/api/v1/users/{user_b.id}",
        json={"role": "CEO", "status": "DEACTIVATED", "name": "Changed"},
        headers=_auth(token_a),
    )
    assert resp.status_code == 404
    assert resp.json()["code"] == "NOT_FOUND"

    db.refresh(user_b)
    assert user_b.role == UserRole.EMPLOYEE
    assert user_b.status == UserStatus.ACTIVE
    assert user_b.name != "Changed"


# ---------------------------------------------------------------------------
# EP-09: POST /users/{id}/password-link
# ---------------------------------------------------------------------------


def test_password_link_for_other_org_user_404_and_no_token(client, db, settings):
    _org_a, _admin_a, token_a, org_b, _admin_b, _tb, _rb = _two_orgs(db, settings)
    user_b, _ = _create_user(db, settings, org_b.id, UserRole.EMPLOYEE)

    resp = client.post(f"/api/v1/users/{user_b.id}/password-link", headers=_auth(token_a))
    assert resp.status_code == 404

    invitations = (
        db.query(AuthToken)
        .filter(AuthToken.user_id == user_b.id, AuthToken.purpose == TokenPurpose.INVITATION)
        .count()
    )
    assert invitations == 0


# ---------------------------------------------------------------------------
# EP-10: GET /users/directory
# ---------------------------------------------------------------------------


def test_directory_excludes_other_org(client, db, settings):
    org_a, _admin_a, _ta, org_b, _admin_b, _tb, _rb = _two_orgs(db, settings)
    _pm_a, token_pm_a = _create_user(db, settings, org_a.id, UserRole.PROJECT_MANAGER)
    user_b, _ = _create_user(db, settings, org_b.id, UserRole.EMPLOYEE)

    resp = client.get("/api/v1/users/directory", headers=_auth(token_pm_a))
    assert resp.status_code == 200, resp.text
    ids = {entry["id"] for entry in resp.json()}
    assert str(user_b.id) not in ids
    for user_id in ids:
        assert db.get(User, uuid.UUID(user_id)).organization_id == org_a.id


# ---------------------------------------------------------------------------
# EP-11: GET and PATCH /users/me
# ---------------------------------------------------------------------------


def test_profile_returns_and_changes_only_own_user(client, db, settings):
    org_a, _admin_a, _ta, org_b, _admin_b, _tb, _rb = _two_orgs(db, settings)
    user_a, token_user_a = _create_user(db, settings, org_a.id, UserRole.EMPLOYEE)
    user_b, _ = _create_user(db, settings, org_b.id, UserRole.EMPLOYEE)
    name_b = user_b.name
    org_b.name = "Other Org B"  # both fixtures are "Test Corp"; make them differ
    db.flush()

    resp = client.get("/api/v1/users/me", headers=_auth(token_user_a))
    assert resp.status_code == 200, resp.text
    assert resp.json()["id"] == str(user_a.id)
    # UI-01: the header shows the caller's own organization, never another one.
    assert resp.json()["organizationName"] == org_a.name

    resp = client.patch("/api/v1/users/me", json={"name": "Renamed A"}, headers=_auth(token_user_a))
    assert resp.status_code == 200, resp.text
    assert resp.json()["organizationName"] == org_a.name
    db.refresh(user_b)
    assert user_b.name == name_b


# ---------------------------------------------------------------------------
# EP-12: GET and PUT /organization/settings
# ---------------------------------------------------------------------------


def test_settings_read_and_change_only_own_org(client, db, settings):
    org_a, _admin_a, token_a, org_b, _admin_b, _tb, _rb = _two_orgs(db, settings)
    org_b.name = "Org B Name"
    db.flush()
    retention_b = org_b.retention_days

    resp = client.get("/api/v1/organization/settings", headers=_auth(token_a))
    assert resp.status_code == 200, resp.text
    assert resp.json()["organizationName"] == org_a.name

    resp = client.put(
        "/api/v1/organization/settings",
        json={
            "organizationName": "Org A Renamed",
            "retentionDays": 7,
            "defaultLanguage": "ur",
            "timeZone": "UTC",
            "consentText": "",
        },
        headers=_auth(token_a),
    )
    assert resp.status_code == 200, resp.text

    db.refresh(org_b)
    assert org_b.name == "Org B Name"
    assert org_b.retention_days == retention_b
    assert db.get(Organization, org_a.id).name == "Org A Renamed"


# ---------------------------------------------------------------------------
# EP-13: GET /audit-events
# ---------------------------------------------------------------------------


def test_audit_events_exclude_other_org(client, db, settings):
    org_a, _admin_a, token_a, _org_b, _admin_b, token_b, _rb = _two_orgs(db, settings)

    # Create an audited event in organization B (settings change).
    resp = client.put(
        "/api/v1/organization/settings",
        json={
            "organizationName": "Org B Audited",
            "retentionDays": 30,
            "defaultLanguage": "en",
            "timeZone": "UTC",
            "consentText": "",
        },
        headers=_auth(token_b),
    )
    assert resp.status_code == 200, resp.text

    resp = client.get("/api/v1/audit-events?pageSize=100", headers=_auth(token_a))
    assert resp.status_code == 200, resp.text
    for item in resp.json()["items"]:
        event = db.get(AuditEvent, int(item["id"]))
        assert event.organization_id == org_a.id
        assert item["objectLabel"] != "Org B Audited"
