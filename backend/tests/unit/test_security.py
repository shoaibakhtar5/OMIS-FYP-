"""Unit tests for security utilities (hashing, JWT, password policy)."""

import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.security import (
    create_access_token,
    decode_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    validate_password_policy,
    verify_password,
)
from tests.conftest import Settings


@pytest.fixture()
def test_settings() -> Settings:
    return Settings(
        database_url="postgresql+psycopg://omis:omis@localhost:5432/omis_test",
        jwt_secret="test-secret-key-32-chars-minimum!",
        access_token_minutes=30,
        refresh_token_days=7,
        frontend_app_url="http://localhost:5173",
        smtp_host=None,
        smtp_port=587,
        smtp_username=None,
        smtp_password=None,
        smtp_from_email="noreply@omis.test",
        environment="test",
    )


# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------


def test_hash_and_verify_password_roundtrip():
    """Argon2 hash can be verified against plaintext (NFR-SEC-02)."""
    plain = "MySecurePass1!"
    hashed = hash_password(plain)
    assert hashed != plain
    assert verify_password(plain, hashed)


def test_verify_wrong_password_returns_false():
    hashed = hash_password("correct123")
    assert not verify_password("wrong456", hashed)


def test_verify_against_none_returns_false():
    assert not verify_password("any", None)


# ---------------------------------------------------------------------------
# Password policy
# ---------------------------------------------------------------------------


def test_validate_password_policy_valid():
    assert validate_password_policy("Secure123") == []


def test_validate_password_policy_too_short():
    errors = validate_password_policy("Ab1")
    assert any("8 characters" in e for e in errors)


def test_validate_password_policy_no_letter():
    errors = validate_password_policy("12345678")
    assert any("letter" in e for e in errors)


def test_validate_password_policy_no_digit():
    errors = validate_password_policy("abcdefgh")
    assert any("digit" in e for e in errors)


def test_validate_password_policy_multiple_violations():
    errors = validate_password_policy("abc")
    assert len(errors) >= 2


# ---------------------------------------------------------------------------
# Opaque token generation
# ---------------------------------------------------------------------------


def test_generate_opaque_token_is_url_safe_string():
    token = generate_opaque_token()
    assert isinstance(token, str)
    assert len(token) >= 60  # 48 bytes → ~64 URL-safe base64 chars


def test_tokens_are_unique():
    tokens = {generate_opaque_token() for _ in range(10)}
    assert len(tokens) == 10


# ---------------------------------------------------------------------------
# Token hashing (SHA-256 determinism)
# ---------------------------------------------------------------------------


def test_hash_token_deterministic():
    """Same input always produces same SHA-256 hex digest (DD-04)."""
    token = "some-opaque-token-value"
    assert hash_token(token) == hash_token(token)


def test_hash_token_different_inputs():
    assert hash_token("token-a") != hash_token("token-b")


def test_hash_token_is_hex_string():
    h = hash_token("test")
    assert len(h) == 64  # SHA-256 → 32 bytes → 64 hex chars


# ---------------------------------------------------------------------------
# JWT access token
# ---------------------------------------------------------------------------


def test_create_and_decode_access_token(test_settings):
    """JWT round-trip includes expected claims (NFR-SEC-03)."""
    user_id = uuid.uuid4()
    org_id = uuid.uuid4()
    session_id = uuid.uuid4()

    token = create_access_token(
        user_id=user_id,
        organization_id=org_id,
        role="SUPER_ADMIN",
        session_id=session_id,
        settings=test_settings,
    )
    payload = decode_access_token(token, test_settings)

    assert payload["sub"] == str(user_id)
    assert payload["org"] == str(org_id)
    assert payload["role"] == "SUPER_ADMIN"
    assert payload["sid"] == str(session_id)
    assert payload["type"] == "access"


def test_decode_expired_token_raises(test_settings):
    """An expired JWT raises jwt.ExpiredSignatureError."""
    past = datetime.now(UTC) - timedelta(hours=1)
    user_id = uuid.uuid4()
    org_id = uuid.uuid4()
    session_id = uuid.uuid4()

    token = create_access_token(
        user_id=user_id,
        organization_id=org_id,
        role="EMPLOYEE",
        session_id=session_id,
        settings=test_settings,
        now=past - timedelta(minutes=30),  # issued 90 min ago, expired 60 min ago
    )
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(token, test_settings)


def test_decode_token_wrong_secret_raises(test_settings):
    """Modifying the JWT secret makes the signature invalid."""
    token = create_access_token(
        user_id=uuid.uuid4(),
        organization_id=uuid.uuid4(),
        role="EMPLOYEE",
        session_id=uuid.uuid4(),
        settings=test_settings,
    )
    bad_settings = Settings(
        database_url=test_settings.database_url,
        jwt_secret="totally-different-secret-key-32-chars!!",
        access_token_minutes=30,
        refresh_token_days=7,
        frontend_app_url="http://localhost:5173",
        smtp_host=None,
        smtp_port=587,
        smtp_username=None,
        smtp_password=None,
        smtp_from_email="noreply@omis.test",
        environment="test",
    )
    with pytest.raises(jwt.PyJWTError):
        decode_access_token(token, bad_settings)
