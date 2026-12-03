"""SQLAlchemy ORM models for tasks, task history, notifications, and audit events (Table 49)."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    desc,
)
from sqlalchemy import (
    Enum as SqlEnum,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.enums import NotificationType, TaskAction, TaskOrigin, TaskStatus
from app.models.tenant import utc_now


def _enum_values(enum_cls):
    return [member.value for member in enum_cls]


class Task(Base):
    """Action item task with human-in-the-loop approval lifecycle (SDS Table 49, BR-02, BR-11)."""

    __tablename__ = "tasks"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_tasks_id_org"),
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_tasks_meeting_org",
        ),
        ForeignKeyConstraint(
            ["analysis_id", "organization_id"],
            ["analysis_results.id", "analysis_results.organization_id"],
            ondelete="SET NULL",
            name="fk_tasks_analysis_org",
        ),
        ForeignKeyConstraint(
            ["owner_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_tasks_owner_org",
        ),
        ForeignKeyConstraint(
            ["suggested_owner_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_tasks_suggested_owner_org",
        ),
        ForeignKeyConstraint(
            ["created_by", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_tasks_created_by_org",
        ),
        Index("ix_tasks_owner_status", "owner_id", "status"),
        Index("ix_tasks_meeting_status", "meeting_id", "status"),
        Index("ix_tasks_status_created_at", "status", "created_at"),
        Index("ix_tasks_search_vector", "search_vector", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=False
    )
    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    analysis_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    suggested_owner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    owner_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_candidates: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    owner_needed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[TaskStatus] = mapped_column(
        SqlEnum(TaskStatus, name="task_status", values_callable=_enum_values),
        nullable=False,
    )
    origin: Mapped[TaskOrigin] = mapped_column(
        SqlEnum(TaskOrigin, name="task_origin", values_callable=_enum_values),
        nullable=False,
    )
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed(
            "to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, ''))",
            persisted=True,
        ),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )


class TaskHistory(Base):
    """Append-only history of task modifications (SDS Table 49, DBR-07, FR-TM-10)."""

    __tablename__ = "task_history"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "organization_id"],
            ["tasks.id", "tasks.organization_id"],
            ondelete="CASCADE",
            name="fk_task_history_task_org",
        ),
        ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_task_history_user_org",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    action: Mapped[TaskAction] = mapped_column(
        SqlEnum(TaskAction, name="task_action", values_callable=_enum_values),
        nullable=False,
    )
    old_values: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    new_values: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class Notification(Base):
    """In-app notification with generic text only (SDS Table 49, FR-NT-04)."""

    __tablename__ = "notifications"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="CASCADE",
            name="fk_notifications_user_org",
        ),
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="SET NULL",
            name="fk_notifications_meeting_org",
        ),
        Index("ix_notifications_user_read_at", "user_id", "read_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    type: Mapped[NotificationType] = mapped_column(
        SqlEnum(NotificationType, name="notification_type", values_callable=_enum_values),
        nullable=False,
    )
    message: Mapped[str] = mapped_column(String(300), nullable=False)
    meeting_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class AuditEvent(Base):
    """Append-only security and administration audit event (SDS Table 49, DBR-07, FR-UM-16)."""

    __tablename__ = "audit_events"
    __table_args__ = (
        Index("ix_audit_events_org_created_desc", "organization_id", desc("created_at")),
        Index("ix_audit_events_created_desc", desc("created_at")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    # The organization the event concerns (NOT NULL, docs/ISSUES.md #2); platform
    # events use the organization they are about (docs/ISSUES.md #23).
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    # Not tied to the event's organization: the platform Super Admin acts on
    # organizations they do not belong to (EP-44 to EP-47).
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    object_type: Mapped[str] = mapped_column(String(80), nullable=False)
    object_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    object_label: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    details: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
