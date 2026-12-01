"""SQLAlchemy ORM models for transcripts, speaker mappings, and AI analysis (SDS Table 48)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Computed,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy import (
    Enum as SqlEnum,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.enums import AnalysisLanguage, SourceItemType
from app.models.tenant import utc_now


def _enum_values(enum_cls):
    return [member.value for member in enum_cls]


class TranscriptSegment(Base):
    """Immutable speaker-attributed transcript passage (SDS Table 48, BR-13, DD-11)."""

    __tablename__ = "transcript_segments"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_transcript_segments_id_org"),
        UniqueConstraint("meeting_id", "seq", name="uq_transcript_segments_meeting_seq"),
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_transcript_segments_meeting_org",
        ),
        ForeignKeyConstraint(
            ["speaker_user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_transcript_segments_speaker_user_org",
        ),
        ForeignKeyConstraint(
            ["track_id", "organization_id"],
            ["recording_tracks.id", "recording_tracks.organization_id"],
            ondelete="SET NULL",
            name="fk_transcript_segments_track_org",
        ),
        Index("ix_transcript_segments_meeting_seq", "meeting_id", "seq"),
        Index("ix_transcript_segments_search_vector", "search_vector", postgresql_using="gin"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    speaker_label: Mapped[str | None] = mapped_column(String(20), nullable=True)
    speaker_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    track_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str | None] = mapped_column(String(10), nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_overlap: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    words: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('simple', coalesce(text, ''))", persisted=True),
        nullable=False,
    )


class SpeakerMapping(Base):
    """Uploaded-recording speaker label mapping to user or Unknown (SDS Table 48)."""

    __tablename__ = "speaker_mappings"
    __table_args__ = (
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_speaker_mappings_meeting_org",
        ),
        ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_speaker_mappings_user_org",
        ),
    )

    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    speaker_label: Mapped[str] = mapped_column(String(20), primary_key=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class AnalysisResult(Base):
    """LLM analysis output run for a meeting (SDS Table 48, FR-MA-10)."""

    __tablename__ = "analysis_results"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_analysis_results_id_org"),
        ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_analysis_results_meeting_org",
        ),
        Index("ix_analysis_results_search_vector", "search_vector", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    meeting_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    run_number: Mapped[int] = mapped_column(Integer, nullable=False)
    is_current: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[AnalysisLanguage] = mapped_column(
        SqlEnum(AnalysisLanguage, name="analysis_language", values_callable=_enum_values),
        nullable=False,
        default=AnalysisLanguage.EN,
    )
    model_name: Mapped[str] = mapped_column(String(100), nullable=False)
    model_version: Mapped[str] = mapped_column(String(100), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(50), nullable=False)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('simple', coalesce(summary, ''))", persisted=True),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class Decision(Base):
    """Extracted meeting decision linked to transcript segments (SDS Table 48)."""

    __tablename__ = "decisions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["analysis_id", "organization_id"],
            ["analysis_results.id", "analysis_results.organization_id"],
            ondelete="CASCADE",
            name="fk_decisions_analysis_org",
        ),
        Index("ix_decisions_search_vector", "search_vector", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    analysis_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    statement: Mapped[str] = mapped_column(Text, nullable=False)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('simple', coalesce(statement, ''))", persisted=True),
        nullable=False,
    )


class Risk(Base):
    """Extracted meeting risk linked to transcript segments (SDS Table 48)."""

    __tablename__ = "risks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["analysis_id", "organization_id"],
            ["analysis_results.id", "analysis_results.organization_id"],
            ondelete="CASCADE",
            name="fk_risks_analysis_org",
        ),
        Index("ix_risks_search_vector", "search_vector", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    analysis_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    raised_by_label: Mapped[str | None] = mapped_column(String(20), nullable=True)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('simple', coalesce(description, ''))", persisted=True),
        nullable=False,
    )


class SourceRef(Base):
    """Link from a decision, risk, or task to its supporting transcript segment (DD-08)."""

    __tablename__ = "source_refs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["segment_id", "organization_id"],
            ["transcript_segments.id", "transcript_segments.organization_id"],
            ondelete="CASCADE",
            name="fk_source_refs_segment_org",
        ),
        Index("ix_source_refs_item", "item_type", "item_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    item_type: Mapped[SourceItemType] = mapped_column(
        SqlEnum(SourceItemType, name="source_item_type", values_callable=_enum_values),
        nullable=False,
    )
    item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    segment_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
