"""Platform model: access requests (EP-01) and the platform Super Admin (EP-43 to EP-48).

docs/ISSUES.md #23. The Super Admin belongs to no organization, approves or rejects
requests, suspends organizations and reads the platform audit log; a suspended
organization's users are refused at login, at refresh and on every request.
"""

import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.cli import CliError, create_super_admin
from app.core.enums import OrganizationStatus, UserRole, UserStatus
from app.models.tenant import Organization, User
from app.models.workflow import AuditEvent
from tests.conftest import _create_org_and_admin, _create_platform_admin, _create_user

API = "/api/v1"
PASSWORD = "Admin123!"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _request(client, **overrides):
    body = {
        "organizationName": "Acme Traders",
        "contactName": "Sana Malik",
        "contactEmail": f"sana-{uuid.uuid4().hex[:6]}@acme.org",
        "message": "We run weekly project meetings.",
    }
    body.update(overrides)
    return client.post(f"{API}/organization-requests", json=body)


def _pending_org(client, db, **overrides) -> Organization:
    """Send a request through EP-01 and return the PENDING organization it made."""
    overrides.setdefault("contactEmail", f"contact-{uuid.uuid4().hex[:6]}@acme.org")
    resp = _request(client, **overrides)
    assert resp.status_code == 201, resp.text
    return db.scalars(
        select(Organization).where(Organization.contact_email == overrides["contactEmail"])
    ).one()


def _login(client, email: str, password: str = PASSWORD):
    return client.post(f"{API}/auth/login", json={"email": email, "password": password})


# ---------------------------------------------------------------------------
# EP-01: request access (public)
# ---------------------------------------------------------------------------


def test_a_request_creates_only_a_pending_organization(client, db):
    email = f"sana-{uuid.uuid4().hex[:6]}@acme.org"
    resp = _request(client, contactEmail=email)

    assert resp.status_code == 201, resp.text
    assert resp.json() == {"status": "PENDING"}
    org = db.scalars(select(Organization).where(Organization.contact_email == email)).one()
    assert (org.status, org.name, org.contact_name) == (
        OrganizationStatus.PENDING,
        "Acme Traders",
        "Sana Malik",
    )
    assert db.scalars(select(User).where(User.organization_id == org.id)).all() == []
    event = db.scalars(select(AuditEvent).where(AuditEvent.organization_id == org.id)).one()
    assert (event.action, event.actor_id) == ("organization_requested", None)
    # Nobody is signed in and no account exists yet.
    assert _login(client, email).status_code == 401


def test_request_rules(client, db, settings):
    _org, ceo, _token, _rt = _create_org_and_admin(db, settings)
    resp = _request(client, contactEmail=ceo.email.upper())
    assert (resp.status_code, resp.json()["code"]) == (409, "EMAIL_TAKEN")

    email = f"wait-{uuid.uuid4().hex[:6]}@acme.org"
    assert _request(client, contactEmail=email).status_code == 201
    resp = _request(client, contactEmail=email.upper(), organizationName="Other")
    assert (resp.status_code, resp.json()["code"]) == (409, "REQUEST_PENDING")

    for bad in ({"organizationName": "  "}, {"contactName": ""}, {"contactEmail": "x"}):
        assert _request(client, **bad).status_code == 422, bad


def test_a_rejected_organization_may_ask_again(client, db, platform_admin):
    _admin, token = platform_admin
    email = f"again-{uuid.uuid4().hex[:6]}@acme.org"
    org = _pending_org(client, db, contactEmail=email)
    client.post(f"{API}/platform/organizations/{org.id}/reject", headers=_auth(token))

    assert _request(client, contactEmail=email).status_code == 201


# ---------------------------------------------------------------------------
# EP-43 to EP-47: the platform Super Admin decides
# ---------------------------------------------------------------------------


def test_approve_activates_and_creates_the_ceo_who_can_then_sign_in(client, db, platform_admin):
    _admin, token = platform_admin
    email = f"ceo-{uuid.uuid4().hex[:6]}@acme.org"
    org = _pending_org(client, db, contactEmail=email)

    resp = client.post(f"{API}/platform/organizations/{org.id}/approve", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert (body["organization"]["status"], body["organization"]["userCount"]) == ("ACTIVE", 1)
    assert body["organization"]["decidedAt"] is not None
    first = body["firstAccount"]
    assert (first["role"], first["status"], first["orgId"]) == ("CEO", "INVITED", str(org.id))
    assert first["email"] == email.lower()

    link_token = body["passwordLink"]["link"].split("token=")[1]
    resp = client.post(
        f"{API}/auth/password-reset/confirm", json={"token": link_token, "password": PASSWORD}
    )
    assert resp.status_code == 204, resp.text
    assert _login(client, email).status_code == 200

    resp = client.post(f"{API}/platform/organizations/{org.id}/approve", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (409, "INVALID_STATE")


def test_approve_refuses_when_the_contact_email_got_an_account_meanwhile(
    client, db, settings, platform_admin
):
    _admin, token = platform_admin
    email = f"late-{uuid.uuid4().hex[:6]}@acme.org"
    org = _pending_org(client, db, contactEmail=email)
    other_org, _ceo, _t, _r = _create_org_and_admin(db, settings)
    _create_user(db, settings, other_org.id, UserRole.EMPLOYEE, email=email)

    resp = client.post(f"{API}/platform/organizations/{org.id}/approve", headers=_auth(token))

    assert (resp.status_code, resp.json()["code"]) == (409, "EMAIL_TAKEN")
    db.expire_all()
    assert db.get(Organization, org.id).status == OrganizationStatus.PENDING


def test_reject_keeps_the_request_with_its_reason(client, db, platform_admin):
    _admin, token = platform_admin
    org = _pending_org(client, db)

    resp = client.post(
        f"{API}/platform/organizations/{org.id}/reject",
        json={"reason": "  Not a company.  "},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert (resp.json()["status"], resp.json()["rejectionReason"]) == ("REJECTED", "Not a company.")
    assert db.scalars(select(User).where(User.organization_id == org.id)).all() == []
    for action in ("approve", "reject", "suspend"):
        resp = client.post(f"{API}/platform/organizations/{org.id}/{action}", headers=_auth(token))
        assert (resp.status_code, resp.json()["code"]) == (409, "INVALID_STATE"), action
    resp = client.post(f"{API}/platform/organizations/{uuid.uuid4()}/approve", headers=_auth(token))
    assert resp.status_code == 404


def test_list_organizations_filters_and_searches(client, db, settings, platform_admin):
    _admin, token = platform_admin
    active, _ceo, _t, _r = _create_org_and_admin(db, settings)
    tag = uuid.uuid4().hex[:6]
    pending = _pending_org(client, db, organizationName=f"Zeta {tag}")

    resp = client.get(f"{API}/platform/organizations", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    items = {i["id"]: i for i in resp.json()["items"]}
    assert items[str(active.id)]["userCount"] == 1
    assert items[str(pending.id)]["userCount"] == 0
    assert items[str(pending.id)]["message"] == "We run weekly project meetings."

    resp = client.get(
        f"{API}/platform/organizations",
        params={"status": "PENDING", "q": tag},
        headers=_auth(token),
    )
    assert [i["id"] for i in resp.json()["items"]] == [str(pending.id)]
    resp = client.get(
        f"{API}/platform/organizations",
        params={"q": pending.contact_email.upper()},
        headers=_auth(token),
    )
    assert [i["id"] for i in resp.json()["items"]] == [str(pending.id)]


@pytest.mark.parametrize("role", [UserRole.CEO, UserRole.HR_MANAGER, UserRole.EMPLOYEE])
def test_only_the_platform_admin_uses_the_platform_endpoints(client, db, settings, role):
    org, _ceo, _t, _r = _create_org_and_admin(db, settings)
    _user, token = _create_user(db, settings, org.id, role)
    for method, path in (
        ("get", "/platform/organizations"),
        ("post", f"/platform/organizations/{org.id}/suspend"),
        ("post", f"/platform/organizations/{org.id}/first-account/password-link"),
        ("get", "/platform/audit-events"),
    ):
        resp = getattr(client, method)(f"{API}{path}", headers=_auth(token))
        assert resp.status_code == 403, path


def test_suspension_refuses_login_refresh_and_every_request_until_reactivated(
    client, db, settings, platform_admin
):
    _admin, admin_token = platform_admin
    org, ceo, _old_token, _r = _create_org_and_admin(db, settings)
    signed_in = _login(client, ceo.email).json()

    resp = client.post(f"{API}/platform/organizations/{org.id}/suspend", headers=_auth(admin_token))
    assert (resp.status_code, resp.json()["status"]) == (200, "SUSPENDED")

    def refused(resp):
        return (resp.status_code, resp.json()["code"]) == (403, "ORGANIZATION_SUSPENDED")

    assert refused(_login(client, ceo.email))
    assert refused(client.get(f"{API}/users/me", headers=_auth(signed_in["accessToken"])))
    assert refused(
        client.post(f"{API}/auth/refresh", json={"refreshToken": signed_in["refreshToken"]})
    )
    # No data is deleted.
    db.expire_all()
    assert db.get(User, ceo.id).status == UserStatus.ACTIVE

    resp = client.post(
        f"{API}/platform/organizations/{org.id}/reactivate", headers=_auth(admin_token)
    )
    assert (resp.status_code, resp.json()["status"]) == (200, "ACTIVE")
    assert _login(client, ceo.email).status_code == 200
    # Suspending revoked the old sessions: the old refresh token no longer works.
    resp = client.post(f"{API}/auth/refresh", json={"refreshToken": signed_in["refreshToken"]})
    assert resp.status_code == 401
    resp = client.post(
        f"{API}/platform/organizations/{org.id}/reactivate", headers=_auth(admin_token)
    )
    assert (resp.status_code, resp.json()["code"]) == (409, "INVALID_STATE")


def test_new_link_for_the_first_account(client, db, settings, platform_admin):
    _admin, admin_token = platform_admin
    org, ceo, _t, _r = _create_org_and_admin(db, settings)
    _create_user(db, settings, org.id, UserRole.CEO)  # a later CEO is not the first account
    url = f"{API}/platform/organizations/{org.id}/first-account/password-link"

    resp = client.post(url, headers=_auth(admin_token))

    assert resp.status_code == 200, resp.text
    link_token = resp.json()["link"].split("token=")[1]
    resp = client.post(
        f"{API}/auth/password-reset/confirm", json={"token": link_token, "password": "Fresh123!"}
    )
    assert resp.status_code == 204
    assert _login(client, ceo.email, "Fresh123!").status_code == 200

    client.post(f"{API}/platform/organizations/{org.id}/suspend", headers=_auth(admin_token))
    resp = client.post(url, headers=_auth(admin_token))
    assert (resp.status_code, resp.json()["code"]) == (409, "INVALID_STATE")


# ---------------------------------------------------------------------------
# EP-48 and EP-13: audit logs
# ---------------------------------------------------------------------------


def test_platform_audit_log_names_the_organization(client, db, settings, platform_admin):
    admin, admin_token = platform_admin
    org = _pending_org(client, db)
    client.post(f"{API}/platform/organizations/{org.id}/approve", headers=_auth(admin_token))
    other, _ceo, _t, _r = _create_org_and_admin(db, settings)

    resp = client.get(
        f"{API}/platform/audit-events",
        params={"organizationId": str(org.id)},
        headers=_auth(admin_token),
    )

    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert [i["action"] for i in items] == ["organization_approved", "organization_requested"]
    approved = items[0]
    assert (approved["organizationId"], approved["organizationName"]) == (str(org.id), org.name)
    assert (approved["actorId"], approved["actorName"]) == (str(admin.id), admin.name)
    resp = client.get(
        f"{API}/platform/audit-events",
        params={"organizationId": str(other.id), "action": "organization_approved"},
        headers=_auth(admin_token),
    )
    assert resp.json()["total"] == 0


def test_the_ceo_sees_platform_events_about_their_organization(client, db, platform_admin):
    _admin, admin_token = platform_admin
    email = f"ceo-{uuid.uuid4().hex[:6]}@acme.org"
    org = _pending_org(client, db, contactEmail=email)
    body = client.post(
        f"{API}/platform/organizations/{org.id}/approve", headers=_auth(admin_token)
    ).json()
    link_token = body["passwordLink"]["link"].split("token=")[1]
    client.post(
        f"{API}/auth/password-reset/confirm", json={"token": link_token, "password": PASSWORD}
    )
    ceo_token = _login(client, email).json()["accessToken"]

    actions = [
        e["action"]
        for e in client.get(f"{API}/audit-events", headers=_auth(ceo_token)).json()["items"]
    ]
    assert "organization_approved" in actions


# ---------------------------------------------------------------------------
# The platform Super Admin's own account
# ---------------------------------------------------------------------------


def test_the_platform_admin_signs_in_refreshes_and_signs_out(client, db, settings):
    admin, _token = _create_platform_admin(db, settings, password=PASSWORD)

    resp = _login(client, admin.email)
    assert resp.status_code == 200, resp.text
    tokens = resp.json()
    resp = client.post(f"{API}/auth/refresh", json={"refreshToken": tokens["refreshToken"]})
    assert resp.status_code == 200, resp.text
    tokens = resp.json()
    me = client.get(f"{API}/users/me", headers=_auth(tokens["accessToken"])).json()
    assert (me["role"], me["orgId"]) == ("SUPER_ADMIN", None)
    resp = client.post(
        f"{API}/auth/logout",
        json={"refreshToken": tokens["refreshToken"]},
        headers=_auth(tokens["accessToken"]),
    )
    assert resp.status_code == 204
    # audit_events.organization_id stays NOT NULL (ISSUES #2): their own events,
    # which concern no organization, go to the application log instead.
    assert db.scalars(select(AuditEvent).where(AuditEvent.actor_id == admin.id)).all() == []


def test_the_platform_admin_cannot_read_meetings(client, platform_admin):
    _admin, token = platform_admin
    resp = client.get(f"{API}/meetings", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (403, "FORBIDDEN_MEETING_CONTENT")


def test_only_the_super_admin_has_no_organization(db, settings):
    """Database check: SUPER_ADMIN if and only if organization_id is null."""
    org, _ceo, _t, _r = _create_org_and_admin(db, settings)
    for role, org_id in ((UserRole.SUPER_ADMIN, org.id), (UserRole.CEO, None)):
        savepoint = db.begin_nested()
        db.add(
            User(
                organization_id=org_id,
                name="Wrong",
                email=f"wrong-{uuid.uuid4().hex[:6]}@x.org",
                role=role,
                status=UserStatus.ACTIVE,
            )
        )
        with pytest.raises(IntegrityError):
            db.flush()
        savepoint.rollback()


# ---------------------------------------------------------------------------
# python -m app.cli create-super-admin
# ---------------------------------------------------------------------------


def test_command_creates_the_platform_super_admin(client, db):
    email = f"owner-{uuid.uuid4().hex[:6]}@omis.org"
    create_super_admin(db, email=email, name="OMIS Owner", password=PASSWORD)

    admin = db.scalars(select(User).where(User.email == email)).one()
    assert (admin.role, admin.status, admin.organization_id) == (
        UserRole.SUPER_ADMIN,
        UserStatus.ACTIVE,
        None,
    )
    assert _login(client, email).status_code == 200

    for kwargs, message in (
        ({"email": email}, "already exists"),
        ({"email": "not-an-email"}, "valid e-mail"),
        ({"email": "new@omis.org", "password": "short"}, "at least 8"),
        ({"email": "new@omis.org", "name": " "}, "name"),
    ):
        args = {"email": email, "name": "Owner", "password": PASSWORD, **kwargs}
        with pytest.raises(CliError, match=message):
            create_super_admin(db, **args)


def test_access_requests_are_rate_limited_like_login(client, settings):
    for _ in range(settings.login_rate_limit_requests):
        _request(client)
    resp = _request(client)
    assert resp.status_code == 429
    assert "Retry-After" in resp.headers
    # Login attempts are counted separately.
    assert _login(client, "nobody@nowhere.org").status_code == 401


def test_a_newly_approved_organization_sees_no_other_organizations_data(
    client, db, settings, platform_admin
):
    from tests.api.test_meetings_endpoints import _add_meeting

    admin, admin_token = platform_admin
    other, other_ceo, _other_token, _r = _create_org_and_admin(db, settings)
    other_employee, _ = _create_user(db, settings, other.id, UserRole.EMPLOYEE)
    other_meeting = _add_meeting(db, other.id, other_ceo.id, [other_employee.id])

    email = f"new-{uuid.uuid4().hex[:6]}@acme.org"
    org = _pending_org(client, db, contactEmail=email)
    body = client.post(
        f"{API}/platform/organizations/{org.id}/approve", headers=_auth(admin_token)
    ).json()
    link_token = body["passwordLink"]["link"].split("token=")[1]
    client.post(
        f"{API}/auth/password-reset/confirm", json={"token": link_token, "password": PASSWORD}
    )
    token = _login(client, email).json()["accessToken"]
    new_ceo_id = body["firstAccount"]["id"]

    users = client.get(f"{API}/users", headers=_auth(token)).json()
    assert [u["id"] for u in users["items"]] == [new_ceo_id]
    directory = client.get(f"{API}/users/directory", headers=_auth(token)).json()
    assert [u["id"] for u in directory] == [new_ceo_id]
    assert client.get(f"{API}/meetings", headers=_auth(token)).json()["total"] == 0
    assert client.get(f"{API}/meetings/{other_meeting.id}", headers=_auth(token)).status_code == 404
    resp = client.patch(
        f"{API}/users/{other_employee.id}", json={"department": "X"}, headers=_auth(token)
    )
    assert resp.status_code == 404
    events = client.get(f"{API}/audit-events", headers=_auth(token)).json()["items"]
    assert {e["actorId"] for e in events} <= {None, new_ceo_id, str(admin.id)}


def test_renaming_in_the_settings_renames_the_organization_on_the_platform_list(
    client, db, settings, platform_admin
):
    _admin, admin_token = platform_admin
    org, _ceo, ceo_token, _r = _create_org_and_admin(db, settings)
    current = client.get(f"{API}/organization/settings", headers=_auth(ceo_token)).json()
    resp = client.put(
        f"{API}/organization/settings",
        json={**current, "organizationName": "Renamed Corp"},
        headers=_auth(ceo_token),
    )
    assert resp.status_code == 200, resp.text

    items = client.get(
        f"{API}/platform/organizations", params={"q": "Renamed Corp"}, headers=_auth(admin_token)
    ).json()["items"]
    assert [i["id"] for i in items] == [str(org.id)]
