"""Role x endpoint matrix (NFR-SEC-04).

NFR-SEC-04 asks for automated tests that call every endpoint as every role and
compare the answer with the permission table. The table is the `x-roles` list of
each operation in openapi.yaml (the agreed API contract).

For every route the app serves under /api/v1, and for each of the six roles:
- a role that is not in `x-roles` must get 403;
- a role that is in `x-roles` must not get 403 (it may get 404, 422 and so on,
  because the ids in the path are random and the body is empty).

Public operations and the LiveKit webhook have their own `security` in
openapi.yaml and are not called with a user's token, so they are left out.
Operations in openapi.yaml that the app does not serve yet are left out too.
A served route with no `x-roles` (and no own `security`) fails the test, so a new
endpoint cannot be added without saying who may call it.
"""

import re
import uuid
from pathlib import Path

import pytest
import yaml

from app.core.enums import UserRole
from app.main import app
from tests.conftest import _create_org_and_admin, _create_platform_admin, _create_user

API_PREFIX = "/api/v1"
OPENAPI_FILE = Path(__file__).resolve().parents[2] / "openapi.yaml"
METHODS = ("get", "post", "put", "patch", "delete")
# Public and not part of the API contract: the Docker health check.
NOT_IN_CONTRACT = {("GET", "/health")}


def _shape(path: str) -> str:
    """The path with its parameter names removed: the code says {meeting_id} where
    openapi.yaml says {id}."""
    return re.sub(r"\{[^}]+\}", "{}", path)


def _contract() -> dict[tuple[str, str], dict]:
    """(METHOD, path shape) -> operation, for every operation in openapi.yaml."""
    spec = yaml.safe_load(OPENAPI_FILE.read_text(encoding="utf-8"))
    return {
        (method.upper(), _shape(path)): operation
        for path, operations in spec["paths"].items()
        for method, operation in operations.items()
        if method in METHODS
    }


def _served_routes() -> list[tuple[str, str]]:
    """(METHOD, path without /api/v1) for every route the app serves, read from the
    schema FastAPI builds from the code (not from openapi.yaml)."""
    return [
        (method.upper(), path[len(API_PREFIX) :])
        for path, operations in app.openapi()["paths"].items()
        if path.startswith(API_PREFIX)
        for method in operations
        if method in METHODS and (method.upper(), path[len(API_PREFIX) :]) not in NOT_IN_CONTRACT
    ]


def _checked_operations() -> list[tuple[str, str, list[str]]]:
    """(METHOD, path, allowed roles) for every served route that needs a user token."""
    contract = _contract()
    checked = []
    for method, path in _served_routes():
        operation = contract.get((method, _shape(path)))
        if operation is None or "security" in operation:
            continue
        checked.append((method, path, operation.get("x-roles", [])))
    return checked


CHECKED = _checked_operations()


def test_every_served_route_is_in_the_contract_with_roles():
    """A route the app serves must be in openapi.yaml, and say who may call it."""
    contract = _contract()
    missing = [f"{m} {p}" for m, p in _served_routes() if (m, _shape(p)) not in contract]
    no_roles = [f"{m} {p}" for m, p, roles in CHECKED if not roles]
    assert missing == []
    assert no_roles == []


def test_the_matrix_covers_the_main_endpoints():
    """Guard: the matrix really runs (a broken path match would skip everything)."""
    paths = {_shape(path) for _method, path, _roles in CHECKED}
    assert {"/users", "/meetings", "/meetings/{}/tasks", "/audit-events"} <= paths


@pytest.fixture()
def tokens(db, settings) -> dict[str, str]:
    """An access token for each of the six roles; one organization for all but the
    Super Admin, who belongs to none (docs/ISSUES.md #23)."""
    org, _ceo, ceo_token, _refresh = _create_org_and_admin(db, settings)
    tokens = {UserRole.CEO.value: ceo_token}
    for role in UserRole:
        if role in (UserRole.CEO, UserRole.SUPER_ADMIN):
            continue
        _user, token = _create_user(db, settings, org.id, role)
        tokens[role.value] = token
    _admin, tokens[UserRole.SUPER_ADMIN.value] = _create_platform_admin(db, settings)
    return tokens


def _url(path: str) -> str:
    """Fill the path parameters: a random id, or 0 for the chunk number."""
    path = path.replace("{n}", "0")
    return API_PREFIX + re.sub(r"\{[^}]+\}", lambda _m: str(uuid.uuid4()), path)


@pytest.mark.parametrize(
    ("method", "path", "allowed"), CHECKED, ids=[f"{m} {p}" for m, p, _ in CHECKED]
)
def test_only_the_listed_roles_get_through(client, tokens, method, path, allowed):
    wrong = []
    for role in UserRole:
        headers = {"Authorization": f"Bearer {tokens[role.value]}"}
        body = {} if method in ("POST", "PUT", "PATCH") else None
        resp = client.request(method, _url(path), headers=headers, json=body)
        refused = resp.status_code == 403
        if refused == (role.value in allowed):
            wrong.append(f"{role.value}: {resp.status_code}")
    assert wrong == [], f"{method} {path} allows {allowed}"
