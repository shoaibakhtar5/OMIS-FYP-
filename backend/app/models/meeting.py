"""SQLAlchemy ORM models for meetings, recordings, tracks, and jobs (SDS Table 47)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    desc,
)
from sqlalchemy import (
    Enum as SqlEnum,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.enums import (
    JobStage,
    JobState,
    MeetingLanguage,
    MeetingStatus,
    ProcessingStatus,
    RecordingSource,
)
from app.models.tenant import utc_now


def _enum_values(enum_cls):
    return [member.value for member in enum_cls]


class Meeting(Base):
    """Scheduled, live, or recorded meeting (SDS Table 47, BR-12)."""

    __tablename__ = "meetings"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_meetings_id_org"),
        ForeignKeyConstraint(
            ["organizer_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_meetings_organizer_org",
        ),
        ForeignKeyConstraint(
            ["consent_confirmed_by", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_meetings_consent_user_org",
        ),
        Index("ix_meetings_org_scheduled_desc", "organization_id", desc("scheduled_start")),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=False
    )
    organizer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    agenda: Mapped[str | None] = mapped_column(Text, nullable=True)
    scheduled_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expected_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    language: Mapped[MeetingLanguage] = mapped_column(
        SqlEnum(MeetingLanguage, name="meeting_language", values_callable=_enum_values),
        nullable=False,
    )
    status: Mapped[MeetingStatus] = mapped_column(
        SqlEnum(MeetingStatus, name="meeting_status", values_callable=_enum_values),
        nullable=False,
        default=MeetingStatus.SCHEDULED,
    )
    room_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consent_confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    consent_confirmed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )


class MeetingParticipant(Base):
    """Invited meeting participant and attendance timestamps (SDS Table 47, FR-MM-23)."""

    __tablename__ = "meeting_participants"
    __table_args__ = (
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_meeting_participants_meeting_org",
        ),
        ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="CASCADE",
            name="fk_meeting_participants_user_org",
        ),
        Index("ix_meeting_participants_user_id", "user_id"),
    )

    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    notice_ack_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    first_joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MeetingHistory(Base):
    """Change log for meeting edits and cancellations (SDS Table 47, UC-08)."""

    __tablename__ = "meeting_history"
    __table_args__ = (
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_meeting_history_meeting_org",
        ),
        ForeignKeyConstraint(
            ["changed_by", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_meeting_history_user_org",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    changed_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    changes: Mapped[dict] = mapped_column(JSONB, nullable=False)


class Recording(Base):
    """Audio recording metadata and pipeline processing state (SDS Table 47, DD-12)."""

    __tablename__ = "recordings"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_recordings_id_org"),
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_recordings_meeting_org",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, unique=True)
    source: Mapped[RecordingSource] = mapped_column(
        SqlEnum(RecordingSource, name="recording_source", values_callable=_enum_values),
        nullable=False,
    )
    file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    original_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    format: Mapped[str | None] = mapped_column(String(20), nullable=True)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[ProcessingStatus] = mapped_column(
        SqlEnum(ProcessingStatus, name="processing_status", values_callable=_enum_values),
        nullable=False,
    )
    failed_stage: Mapped[str | None] = mapped_column(String(50), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    incomplete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    file_deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class RecordingTrack(Base):
    """Per-participant audio track of a live meeting (SDS Table 47, FR-MM-21)."""

    __tablename__ = "recording_tracks"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_recording_tracks_id_org"),
        ForeignKeyConstraint(
            ["recording_id", "organization_id"],
            ["recordings.id", "recordings.organization_id"],
            ondelete="CASCADE",
            name="fk_recording_tracks_recording_org",
        ),
        ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_recording_tracks_user_org",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    recording_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    offset_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    complete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class ProcessingJob(Base):
    """Background processing job state per stage and attempt (SDS Table 47)."""

    __tablename__ = "processing_jobs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["recording_id", "organization_id"],
            ["recordings.id", "recordings.organization_id"],
            ondelete="CASCADE",
            name="fk_processing_jobs_recording_org",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    recording_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    stage: Mapped[JobStage] = mapped_column(
        SqlEnum(JobStage, name="job_stage", values_callable=_enum_values),
        nullable=False,
    )
    state: Mapped[JobState] = mapped_column(
        SqlEnum(JobState, name="job_state", values_callable=_enum_values),
        nullable=False,
        default=JobState.QUEUED,
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    model_info: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    timings: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
