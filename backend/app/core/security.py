"""Security utilities: Argon2 password hashing, JWT access tokens, opaque token hashing."""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import Settings

_password_hash = PasswordHash((Argon2Hasher(),))


def ensure_utc(dt: datetime) -> datetime:
    """Convert an aware datetime to UTC, or attach UTC if naive."""
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def hash_password(password: str) -> str:
    """Hash a plaintext password with salted Argon2id (NFR-SEC-02)."""
    return _password_hash.hash(password)


def verify_password(plain_password: str, password_hash: str | None) -> bool:
    """Verify a plaintext password against a stored Argon2id hash."""
    if not password_hash:
        return False
    return _password_hash.verify(plain_password, password_hash)


def validate_password_policy(password: str) -> list[str]:
    """Validate FR-UM-11: >= 8 chars, at least one letter and one digit."""
    errors: list[str] = []
    if len(password) < 8:
        errors.append("Password must be at least 8 characters long.")
    if not any(ch.isalpha() for ch in password):
        errors.append("Password must contain at least one letter.")
    if not any(ch.isdigit() for ch in password):
        errors.append("Password must contain at least one digit.")
    return errors


def generate_opaque_token() -> str:
    """Generate a cryptographically random URL-safe token."""
    return secrets.token_urlsafe(48)


def hash_token(raw_token: str) -> str:
    """Return the SHA-256 hex digest of an opaque token (DD-04)."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(
    *,
    user_id: uuid.UUID,
    organization_id: uuid.UUID | None,
    role: str,
    session_id: uuid.UUID,
    settings: Settings,
    now: datetime | None = None,
) -> str:
    """Create a short-lived signed JWT access token (NFR-SEC-03, NFR-SEC-14).
    "org" is null for the platform Super Admin (docs/ISSUES.md #23)."""
    issued_at = now or datetime.now(UTC)
    expires_at = issued_at + timedelta(minutes=settings.access_token_minutes)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "org": str(organization_id) if organization_id else None,
        "role": role,
        "sid": str(session_id),
        "type": "access",
        "jti": str(uuid.uuid4()),
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    """Decode and validate a JWT access token; raise jwt.PyJWTError on failure."""
    payload = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
        options={"require": ["sub", "role", "sid", "exp", "iat", "type"]},
    )
    # "org" must be there but may be null (the platform Super Admin); PyJWT's
    # "require" treats a null claim as missing, so it is checked here.
    if "org" not in payload:
        raise jwt.MissingRequiredClaimError("org")
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Invalid token type")
    return payload


def create_playback_token(
    *,
    recording_id: uuid.UUID,
    organization_id: uuid.UUID,
    settings: Settings,
    now: datetime | None = None,
) -> tuple[str, datetime]:
    """Signed, short-lived token for one recording's audio (NFR-SEC-08, CMP-07).

    The browser's audio player cannot send the Authorization header, so the link
    carries this token. It works only for this recording and only for
    playback_link_minutes; it can never be used as an access token ("type").
    """
    issued_at = now or datetime.now(UTC)
    expires_at = issued_at + timedelta(minutes=settings.playback_link_minutes)
    payload = {
        "rid": str(recording_id),
        "org": str(organization_id),
        "type": "playback",
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)
    return token, expires_at


def decode_playback_token(token: str, recording_id: uuid.UUID, settings: Settings) -> uuid.UUID:
    """Return the organization id if the token is a valid playback token for this
    recording; raise jwt.PyJWTError otherwise (expired, tampered, other recording)."""
    payload = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
        options={"require": ["rid", "org", "type", "exp", "iat"]},
    )
    if payload.get("type") != "playback" or payload.get("rid") != str(recording_id):
        raise jwt.InvalidTokenError("Not a playback token for this recording")
    return uuid.UUID(payload["org"])
