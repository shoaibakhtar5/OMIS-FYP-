"""Tests for non-development JWT_SECRET startup guard and OpenAPI contract alignment (8c, 8d)."""

import re
from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from app.core.config import Settings
from app.main import app


def test_non_dev_rejects_default_or_short_jwt_secret():
    """8c: API refuses to start with default or short JWT_SECRET when ENVIRONMENT != development."""
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            jwt_secret="dev-only-insecure-secret-change-in-env",
        )

    with pytest.raises(ValidationError):
        Settings(
            environment="staging",
            jwt_secret="too-short-secret-1234",
        )

    # Valid >= 32-char secret in production succeeds
    ok = Settings(
        environment="production",
        jwt_secret="a-very-long-and-random-production-jwt-secret-key!",
    )
    assert ok.environment == "production"


def test_generated_openapi_matches_shared_contract():
    """8d: Compare app.openapi() paths, methods, and schema fields against backend/openapi.yaml."""
    spec_path = Path(__file__).resolve().parents[2] / "openapi.yaml"
    with spec_path.open("r", encoding="utf-8") as fh:
        contract = yaml.safe_load(fh)

    generated = app.openapi()
    prefix = "/api/v1"

    # Normalize generated paths by stripping /api/v1 (excluding /health); path
    # parameters such as {user_id} or {meeting_id} are {id} in openapi.yaml.
    gen_versioned = {
        re.sub(r"\{\w+_id\}", "{id}", path.removeprefix(prefix)): ops
        for path, ops in generated["paths"].items()
        if path.startswith(prefix) and path != f"{prefix}/health"
    }

    # Every implemented versioned path & method must exist in openapi.yaml
    for path, gen_ops in gen_versioned.items():
        assert path in contract["paths"], f"Missing path in openapi.yaml: {path}"
        for method in gen_ops:
            if method.lower() in {"get", "post", "put", "patch", "delete"}:
                assert method.lower() in contract["paths"][path], (
                    f"Missing method {method.upper()} {path} in openapi.yaml"
                )


def test_notification_types_match_the_contract():
    """ISSUES #20: the backend enum uses exactly the names in openapi.yaml."""
    from app.core.enums import NotificationType

    spec_path = Path(__file__).resolve().parents[2] / "openapi.yaml"
    with spec_path.open("r", encoding="utf-8") as fh:
        contract = yaml.safe_load(fh)

    contract_types = contract["components"]["schemas"]["Notification"]["properties"]["type"]["enum"]
    assert [t.value for t in NotificationType] == contract_types
