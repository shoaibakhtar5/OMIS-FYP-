"""Auth token repository – hashed token storage with org scoping (DBR-02, NFR-SEC-14)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.enums import TokenPurpose
from app.core.security import ensure_utc, hash_token
from app.models.tenant import AuthToken


class AuthTokenRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def create(
        self,
        *,
        org_id: uuid.UUID,
        user_id: uuid.UUID,
        purpose: TokenPurpose,
        raw_token: str,
        expires_at: datetime,
        session_id: uuid.UUID | None = None,
        last_used_at: datetime | None = None,
    ) -> AuthToken:
        """Store the SHA-256 hash of raw_token only (NFR-SEC-11, DD-04)."""
        token = AuthToken(
            id=uuid.uuid4(),
            organization_id=org_id,
            user_id=user_id,
            purpose=purpose,
            token_hash=hash_token(raw_token),
            expires_at=expires_at,
            session_id=session_id,
            last_used_at=last_used_at,
        )
        self._db.add(token)
        self._db.flush()
        return token

    def get_by_raw_token(self, raw_token: str, purpose: TokenPurpose) -> AuthToken | None:
        """Look up a token by its hash regardless of revocation/expiry (for reuse detection)."""
        stmt = select(AuthToken).where(
            AuthToken.token_hash == hash_token(raw_token),
            AuthToken.purpose == purpose,
        )
        return self._db.scalar(stmt)

    def get_valid(self, raw_token: str, purpose: TokenPurpose) -> AuthToken | None:
        """Look up an un-revoked, unexpired token by its hash."""
        now = datetime.now(UTC)
        stmt = select(AuthToken).where(
            AuthToken.token_hash == hash_token(raw_token),
            AuthToken.purpose == purpose,
            AuthToken.revoked_at.is_(None),
            AuthToken.expires_at > now,
        )
        return self._db.scalar(stmt)

    def revoke(self, token: AuthToken) -> None:
        token.revoked_at = datetime.now(UTC)
        self._db.flush()

    def revoke_refresh_tokens_of_org(self, org_id: uuid.UUID) -> None:
        """End every session of an organization (EP-46 suspend, docs/ISSUES.md #23)."""
        self._db.execute(
            update(AuthToken)
            .where(
                AuthToken.organization_id == org_id,
                AuthToken.purpose == TokenPurpose.REFRESH,
                AuthToken.revoked_at.is_(None),
            )
            .values(revoked_at=datetime.now(UTC))
        )
        self._db.flush()

    def revoke_all_for_user(
        self,
        user_id: uuid.UUID,
        org_id: uuid.UUID,
        purpose: TokenPurpose | None = None,
    ) -> int:
        """Revoke all active tokens for a user (logout all, password change, deactivation)."""
        now = datetime.now(UTC)
        stmt = select(AuthToken).where(
            AuthToken.user_id == user_id,
            AuthToken.organization_id == org_id,
            AuthToken.revoked_at.is_(None),
            AuthToken.expires_at > now,
        )
        if purpose is not None:
            stmt = stmt.where(AuthToken.purpose == purpose)
        rows = list(self._db.scalars(stmt).all())
        for row in rows:
            row.revoked_at = now
        self._db.flush()
        return len(rows)

    def revoke_session(self, session_id: uuid.UUID, org_id: uuid.UUID) -> int:
        """Revoke all refresh tokens in a session (security: presented revoked token)."""
        now = datetime.now(UTC)
        stmt = select(AuthToken).where(
            AuthToken.session_id == session_id,
            AuthToken.organization_id == org_id,
            AuthToken.revoked_at.is_(None),
        )
        rows = list(self._db.scalars(stmt).all())
        for row in rows:
            row.revoked_at = now
        self._db.flush()
        return len(rows)

    def touch_session(
        self,
        session_id: uuid.UUID,
        org_id: uuid.UUID,
        throttle_seconds: int,
    ) -> bool:
        """Update last_used_at at most once per throttle_seconds (NFR-SEC-14)."""
        now = datetime.now(UTC)
        stmt = select(AuthToken).where(
            AuthToken.session_id == session_id,
            AuthToken.organization_id == org_id,
            AuthToken.purpose == TokenPurpose.REFRESH,
            AuthToken.revoked_at.is_(None),
            AuthToken.expires_at > now,
        )
        token = self._db.scalar(stmt)
        if token is None:
            return False
        if token.last_used_at is None:
            token.last_used_at = now
            self._db.flush()
            return True
        elapsed = (now - ensure_utc(token.last_used_at)).total_seconds()
        if elapsed >= throttle_seconds:
            token.last_used_at = now
            self._db.flush()
        return True

    def get_session_last_used(self, session_id: uuid.UUID, org_id: uuid.UUID) -> datetime | None:
        """Return last_used_at for inactivity check (NFR-SEC-14)."""
        stmt = select(AuthToken).where(
            AuthToken.session_id == session_id,
            AuthToken.organization_id == org_id,
            AuthToken.purpose == TokenPurpose.REFRESH,
            AuthToken.revoked_at.is_(None),
        )
        token = self._db.scalar(stmt)
        return token.last_used_at if token else None
