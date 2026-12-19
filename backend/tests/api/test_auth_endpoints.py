"""API tests for auth endpoints EP-02 to EP-06 (HTTP-level via TestClient).

EP-01 (access requests) is tested in test_platform_endpoints.py.

Tests verify status codes, response shapes, and security behaviours.
"""

import uuid

import pytest

from tests.conftest import _create_org_and_admin

BASE = "/api/v1/auth"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _login_payload(email: str, password: str = "Admin123!") -> dict:
    return {"email": email, "password": password}


# ---------------------------------------------------------------------------
# EP-02: POST /api/v1/auth/login
# ---------------------------------------------------------------------------


def _existing_user_email(db, settings) -> str:
    """A CEO of an active organization; password Admin123! (tests/conftest.py)."""
    _org, ceo, _access, _refresh = _create_org_and_admin(db, settings)
    return ceo.email


def test_login_200(client, db, settings):
    email = _existing_user_email(db, settings)
    resp = client.post(f"{BASE}/login", json=_login_payload(email))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "accessToken" in data
    assert "refreshToken" in data
    assert "expiresIn" in data


def test_login_wrong_password_401(client, db, settings):
    email = _existing_user_email(db, settings)
    resp = client.post(f"{BASE}/login", json=_login_payload(email, "WrongPass999"))
    assert resp.status_code == 401
    assert resp.json()["code"] == "INVALID_CREDENTIALS"


def test_login_account_locked_423(client, settings, db):
    email = _existing_user_email(db, settings)
    # Fail 5 times to lock the account
    for _ in range(settings.login_max_failed_attempts):
        client.post(f"{BASE}/login", json=_login_payload(email, "Wrong1234!"))
    resp = client.post(f"{BASE}/login", json=_login_payload(email, "Wrong1234!"))
    assert resp.status_code == 423
    body = resp.json()
    assert body["code"] == "ACCOUNT_LOCKED"
    assert "lockedUntil" in body["details"]


def test_login_unknown_email_401(client):
    resp = client.post(f"{BASE}/login", json=_login_payload("nobody@nowhere.example"))
    assert resp.status_code == 401
    assert resp.json()["code"] == "INVALID_CREDENTIALS"


def test_login_deactivated_user_wrong_password_gets_invalid_credentials(client, db, settings):
    """FR-UM-03: Password is checked before deactivated status."""
    from app.core.enums import UserRole, UserStatus
    from tests.conftest import _create_user

    org, _admin, _at, _rt = _create_org_and_admin(db, settings)
    user, _tok = _create_user(
        db, settings, org.id, UserRole.EMPLOYEE, password="Right123!", status=UserStatus.DEACTIVATED
    )
    wrong_resp = client.post(f"{BASE}/login", json=_login_payload(user.email, "Wrong999!"))
    assert wrong_resp.status_code == 401
    assert wrong_resp.json()["code"] == "INVALID_CREDENTIALS"

    right_resp = client.post(f"{BASE}/login", json=_login_payload(user.email, "Right123!"))
    assert right_resp.status_code == 403
    assert right_resp.json()["code"] == "ACCOUNT_INACTIVE"


# ---------------------------------------------------------------------------
# EP-03: POST /api/v1/auth/refresh
# ---------------------------------------------------------------------------


def _login_and_get_tokens(client, db, settings) -> tuple[str, str]:
    email = _existing_user_email(db, settings)
    resp = client.post(f"{BASE}/login", json=_login_payload(email))
    data = resp.json()
    return data["accessToken"], data["refreshToken"]


def test_refresh_200(client, db, settings):
    _access, refresh = _login_and_get_tokens(client, db, settings)
    resp = client.post(f"{BASE}/refresh", json={"refreshToken": refresh})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "accessToken" in data
    assert data["refreshToken"] != refresh  # rotated


def test_refresh_invalid_token_401(client):
    resp = client.post(f"{BASE}/refresh", json={"refreshToken": "invalid-token-xyz"})
    assert resp.status_code == 401


def test_refresh_already_used_token_401(client, db, settings):
    _access, refresh = _login_and_get_tokens(client, db, settings)
    # First use
    client.post(f"{BASE}/refresh", json={"refreshToken": refresh})
    # Second use with same token (should be detected as reuse)
    resp = client.post(f"{BASE}/refresh", json={"refreshToken": refresh})
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# EP-04: POST /api/v1/auth/logout
# ---------------------------------------------------------------------------


def test_logout_204(client, db, settings):
    access, refresh = _login_and_get_tokens(client, db, settings)
    resp = client.post(
        f"{BASE}/logout",
        json={"refreshToken": refresh},
        headers={"Authorization": f"Bearer {access}"},
    )
    assert resp.status_code == 204


def test_logout_revokes_refresh_token(client, db, settings):
    access, refresh = _login_and_get_tokens(client, db, settings)
    client.post(
        f"{BASE}/logout",
        json={"refreshToken": refresh},
        headers={"Authorization": f"Bearer {access}"},
    )
    resp = client.post(f"{BASE}/refresh", json={"refreshToken": refresh})
    assert resp.status_code == 401


def test_logout_requires_auth(client):
    resp = client.post(f"{BASE}/logout", json={"refreshToken": "any"})
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# EP-05: POST /api/v1/auth/password-reset/request
# ---------------------------------------------------------------------------


def test_password_reset_request_always_204_known_email(client, db, settings):
    email = _existing_user_email(db, settings)
    resp = client.post(f"{BASE}/password-reset/request", json={"email": email})
    assert resp.status_code == 204


def test_password_reset_request_always_204_unknown_email(client):
    resp = client.post(
        f"{BASE}/password-reset/request",
        json={"email": "nobody@nowhere.example"},
    )
    assert resp.status_code == 204  # no user enumeration (FR-UM-06)


# ---------------------------------------------------------------------------
# EP-06: POST /api/v1/auth/password-reset/confirm
# ---------------------------------------------------------------------------


def test_confirm_password_reset_204(client, db, settings):
    """Using a valid invitation token to set password returns 204."""
    org, admin, at, rt = _create_org_and_admin(db, settings)
    # Create a user so we can use their invitation token
    create_resp = client.post(
        "/api/v1/users",
        json={
            "name": "New Staff",
            "email": f"newstaff-{uuid.uuid4().hex[:6]}@corp.com",
            "role": "EMPLOYEE",
            "department": "Engineering",
        },
        headers={"Authorization": f"Bearer {at}"},
    )
    assert create_resp.status_code == 201, create_resp.text
    # When email is not configured, the link is returned in the response
    link_data = create_resp.json().get("passwordLink", {})
    link = link_data.get("link")
    if link is None:
        pytest.skip("Email is configured; no link returned (passwordLink.link is null)")
    token = link.split("token=")[-1]

    resp = client.post(
        f"{BASE}/password-reset/confirm",
        json={"token": token, "password": "NewPass1234!"},
    )
    assert resp.status_code == 204, resp.text


def test_confirm_invalid_token_400(client):
    resp = client.post(
        f"{BASE}/password-reset/confirm",
        json={"token": "completely-invalid-token", "password": "NewPass1234!"},
    )
    assert resp.status_code == 400
    assert resp.json()["code"] == "LINK_INVALID"


# ---------------------------------------------------------------------------
# NFR-SEC-10: Rate limiting on login (10 req/min/IP)
# ---------------------------------------------------------------------------


def test_rate_limit_login_429(client, settings):
    """11th login request within the window must return 429."""
    email = "ratelimit@testcorp.com"
    limit = settings.login_rate_limit_requests
    for _ in range(limit):
        client.post(f"{BASE}/login", json=_login_payload(email, "Wrong1!"))

    resp = client.post(f"{BASE}/login", json=_login_payload(email, "Wrong1!"))
    assert resp.status_code == 429
    assert "Retry-After" in resp.headers


def test_rate_limit_login_ignores_a_forwarded_address_sent_by_the_client(client, settings):
    """A client cannot escape the limit by naming a new address in X-Forwarded-For
    on every attempt: only a trusted proxy may set it (uvicorn, FORWARDED_ALLOW_IPS)."""
    email = "ratelimit-forwarded@testcorp.com"
    limit = settings.login_rate_limit_requests
    for n in range(limit):
        client.post(
            f"{BASE}/login",
            json=_login_payload(email, "Wrong1!"),
            headers={"X-Forwarded-For": f"203.0.113.{n}"},
        )

    resp = client.post(
        f"{BASE}/login",
        json=_login_payload(email, "Wrong1!"),
        headers={"X-Forwarded-For": "203.0.113.200"},
    )
    assert resp.status_code == 429
