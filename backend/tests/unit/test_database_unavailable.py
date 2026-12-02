"""A database that cannot be reached gives 503 DATABASE_UNAVAILABLE, not a 500 (UI-02)."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.config import Settings
from app.core.exceptions import DATABASE_UNAVAILABLE_MESSAGE, register_exception_handlers


def _app_whose_route_hits_a_dead_database() -> FastAPI:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/needs-db")
    def needs_db() -> None:
        raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    return app


def test_unreachable_database_returns_503_with_plain_message():
    with TestClient(_app_whose_route_hits_a_dead_database()) as client:
        resp = client.get("/needs-db")

    assert resp.status_code == 503
    body = resp.json()
    assert body["code"] == "DATABASE_UNAVAILABLE"
    assert body["message"] == DATABASE_UNAVAILABLE_MESSAGE
    # No driver error text reaches the user.
    assert "connection refused" not in resp.text


def test_connect_timeout_has_a_short_default():
    assert Settings().database_connect_timeout_seconds == 5
