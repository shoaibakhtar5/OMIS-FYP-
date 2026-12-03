"""API tests for organization settings and audit event endpoints EP-12 and EP-13.

The CEO only (docs/ISSUES.md #23); `org_and_admin` is the organization's CEO.
"""

import pytest

from app.core.enums import UserRole
from tests.conftest import _create_org_and_admin, _create_platform_admin, _create_user

NOT_CEO_ROLES = [
    UserRole.SUPER_ADMIN,  # the platform Super Admin
    UserRole.PROJECT_MANAGER,
    UserRole.EMPLOYEE,
    UserRole.HR_MANAGER,
    UserRole.MARKETING_MANAGER,
]


# ---------------------------------------------------------------------------
# EP-12: GET & PUT /api/v1/organization/settings
# ---------------------------------------------------------------------------


def test_get_settings_ceo_200(client, org_and_admin):
    org, _admin, access_token, _rt = org_and_admin
    resp = client.get(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["organizationName"] == org.name
    assert "retentionDays" in data
    assert "defaultLanguage" in data
    assert "timeZone" in data
    assert "consentText" in data


@pytest.mark.parametrize("role", NOT_CEO_ROLES)
def test_get_settings_not_ceo_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    if role == UserRole.SUPER_ADMIN:
        _user, token = _create_platform_admin(db, settings)
    else:
        _user, token = _create_user(db, settings, org.id, role)
    resp = client.get(
        "/api/v1/organization/settings",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 403


def test_update_settings_ceo_200(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    payload = {
        "organizationName": "Updated Corp",
        "retentionDays": 90,
        "defaultLanguage": "en",
        "timeZone": "Asia/Karachi",
        "consentText": "Meetings are recorded for internal intelligence.",
    }
    resp = client.put(
        "/api/v1/organization/settings",
        json=payload,
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["organizationName"] == "Updated Corp"
    assert data["retentionDays"] == 90
    assert data["defaultLanguage"] == "en"
    assert data["timeZone"] == "Asia/Karachi"
    assert data["consentText"] == "Meetings are recorded for internal intelligence."


def test_update_settings_invalid_timezone_422(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    resp = client.put(
        "/api/v1/organization/settings",
        json={
            "organizationName": "Updated Corp",
            "retentionDays": 90,
            "defaultLanguage": "en",
            "timeZone": "Mars/Olympus_Mons",
            "consentText": "",
        },
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 422


@pytest.mark.parametrize("role", NOT_CEO_ROLES)
def test_update_settings_not_ceo_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    if role == UserRole.SUPER_ADMIN:
        _user, token = _create_platform_admin(db, settings)
    else:
        _user, token = _create_user(db, settings, org.id, role)
    resp = client.put(
        "/api/v1/organization/settings",
        json={
            "organizationName": "Hacked Corp",
            "retentionDays": 30,
            "defaultLanguage": "en",
            "timeZone": "UTC",
            "consentText": "",
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# EP-13: GET /api/v1/audit-events
# ---------------------------------------------------------------------------


def test_list_audit_events_ceo_200(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    # Trigger an audited action
    client.put(
        "/api/v1/organization/settings",
        json={
            "organizationName": "Audited Corp",
            "retentionDays": 60,
            "defaultLanguage": "en",
            "timeZone": "UTC",
            "consentText": "",
        },
        headers={"Authorization": f"Bearer {access_token}"},
    )
    resp = client.get(
        "/api/v1/audit-events",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "items" in data
    assert data["total"] >= 1
    assert all(isinstance(item["id"], str) for item in data["items"])
    assert any(item["action"] == "settings_changed" for item in data["items"])


def test_list_audit_events_paginated(client, org_and_admin):
    _org, _admin, access_token, _rt = org_and_admin
    resp = client.get(
        "/api/v1/audit-events?page=1&pageSize=5",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["page"] == 1
    assert data["pageSize"] == 5


@pytest.mark.parametrize("role", NOT_CEO_ROLES)
def test_list_audit_events_not_ceo_403(client, db, settings, role):
    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    if role == UserRole.SUPER_ADMIN:
        _user, token = _create_platform_admin(db, settings)
    else:
        _user, token = _create_user(db, settings, org.id, role)
    resp = client.get(
        "/api/v1/audit-events",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 403
