"""SQLAlchemy ORM models for tenant, users, and auth tokens (SDS Table 46)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy import (
    Enum as SqlEnum,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.enums import (
    MeetingLanguage,
    OrganizationStatus,
    TokenPurpose,
    UserRole,
    UserStatus,
)


def utc_now() -> datetime:
    """Return timezone-aware UTC timestamp (DBR-04)."""
    return datetime.now(UTC)


def _enum_values(enum_cls):
    return [member.value for member in enum_cls]


class Organization(Base):
    """Tenant organization owning all workspace data (SDS Table 46, DBR-02)."""

    __tablename__ = "organizations"
    __table_args__ = (
        CheckConstraint(
            "retention_days >= 0 AND retention_days <= 365", name="retention_days_range"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    retention_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    default_language: Mapped[MeetingLanguage] = mapped_column(
        SqlEnum(MeetingLanguage, name="meeting_language", values_callable=_enum_values),
        nullable=False,
        default=MeetingLanguage.EN,
    )
    time_zone: Mapped[str] = mapped_column(String(64), nullable=False, default="Asia/Karachi")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    consent_text: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    # Platform model (docs/ISSUES.md #23): an organization starts as an access request.
    status: Mapped[OrganizationStatus] = mapped_column(
        SqlEnum(OrganizationStatus, name="organization_status", values_callable=_enum_values),
        nullable=False,
        default=OrganizationStatus.PENDING,
    )
    contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    contact_email: Mapped[str] = mapped_column(String(254), nullable=False)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    users: Mapped[list["User"]] = relationship(back_populates="organization")


class User(Base):
    """User account belonging to exactly one organization and one role (BR-01, Table 46)."""

    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_users_id_org"),
        Index("ix_users_email_lower_unique", text("lower(email)"), unique=True),
        Index("ix_users_org_id", "organization_id"),
        # docs/ISSUES.md #23: only the platform Super Admin belongs to no organization.
        CheckConstraint(
            "(role = 'SUPER_ADMIN') = (organization_id IS NULL)",
            name="super_admin_has_no_organization",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[UserRole] = mapped_column(
        SqlEnum(UserRole, name="user_role", values_callable=_enum_values),
        nullable=False,
    )
    department: Mapped[str | None] = mapped_column(String(100), nullable=True)
    status: Mapped[UserStatus] = mapped_column(
        SqlEnum(UserStatus, name="user_status", values_callable=_enum_values),
        nullable=False,
        default=UserStatus.INVITED,
    )
    failed_login_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    email_notifications: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    organization: Mapped[Organization | None] = relationship(back_populates="users")


class AuthToken(Base):
    """Hashed refresh, password reset, and invitation tokens (SDS Table 46, DD-04, NFR-SEC-14)."""

    __tablename__ = "auth_tokens"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="CASCADE",
            name="fk_auth_tokens_user_org",
        ),
        Index("ix_auth_tokens_session_id", "session_id"),
        Index("ix_auth_tokens_user_purpose", "user_id", "purpose"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Null for the platform Super Admin's tokens (docs/ISSUES.md #23). The pair key
    # above is then not checked, so user_id also has its own key.
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    purpose: Mapped[TokenPurpose] = mapped_column(
        SqlEnum(TokenPurpose, name="token_purpose", values_callable=_enum_values),
        nullable=False,
    )
    session_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    token_hash: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
