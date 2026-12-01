"""Initial database schema for all 19 OMIS tables (SDS 3.5, DBR-01 to DBR-07).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-11-30 00:00:00+00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

meeting_language_enum = postgresql.ENUM(
    "en", "ur", "mixed", name="meeting_language", create_type=False
)
user_role_enum = postgresql.ENUM(
    "SUPER_ADMIN",
    "CEO",
    "PROJECT_MANAGER",
    "EMPLOYEE",
    "HR_MANAGER",
    "MARKETING_MANAGER",
    name="user_role",
    create_type=False,
)
user_status_enum = postgresql.ENUM(
    "INVITED", "ACTIVE", "DEACTIVATED", name="user_status", create_type=False
)
token_purpose_enum = postgresql.ENUM(
    "REFRESH", "PASSWORD_RESET", "INVITATION", name="token_purpose", create_type=False
)
meeting_status_enum = postgresql.ENUM(
    "SCHEDULED", "IN_PROGRESS", "ENDED", "CANCELLED", name="meeting_status", create_type=False
)
recording_source_enum = postgresql.ENUM(
    "LIVE", "UPLOAD", name="recording_source", create_type=False
)
processing_status_enum = postgresql.ENUM(
    "UPLOADED",
    "RECORDED",
    "QUEUED",
    "TRANSCRIBING",
    "DIARIZING",
    "AWAITING_SPEAKER_MAPPING",
    "ANALYZING",
    "READY",
    "FAILED",
    name="processing_status",
    create_type=False,
)
job_stage_enum = postgresql.ENUM(
    "TRANSCRIBE_DIARIZE", "ANALYZE", name="job_stage", create_type=False
)
job_state_enum = postgresql.ENUM(
    "QUEUED", "RUNNING", "SUCCEEDED", "FAILED", name="job_state", create_type=False
)
analysis_language_enum = postgresql.ENUM("en", "ur", name="analysis_language", create_type=False)
source_item_type_enum = postgresql.ENUM(
    "DECISION", "RISK", "TASK", name="source_item_type", create_type=False
)
task_status_enum = postgresql.ENUM(
    "SUGGESTED",
    "APPROVED",
    "IN_PROGRESS",
    "COMPLETED",
    "REJECTED",
    name="task_status",
    create_type=False,
)
task_origin_enum = postgresql.ENUM("SYSTEM", "MANUAL", name="task_origin", create_type=False)
task_action_enum = postgresql.ENUM(
    "CREATED",
    "EDITED",
    "APPROVED",
    "REJECTED",
    "REASSIGNED",
    "STATUS_CHANGED",
    name="task_action",
    create_type=False,
)
notification_type_enum = postgresql.ENUM(
    "TASK_APPROVED",
    "MEETING_SCHEDULED",
    "MEETING_UPDATED",
    "MEETING_CANCELLED",
    "RECORDING_PROCESSED",
    "TASKS_PENDING_REVIEW",
    name="notification_type",
    create_type=False,
)

ALL_ENUMS = (
    meeting_language_enum,
    user_role_enum,
    user_status_enum,
    token_purpose_enum,
    meeting_status_enum,
    recording_source_enum,
    processing_status_enum,
    job_stage_enum,
    job_state_enum,
    analysis_language_enum,
    source_item_type_enum,
    task_status_enum,
    task_origin_enum,
    task_action_enum,
    notification_type_enum,
)


def upgrade() -> None:
    """Create all PostgreSQL enums, tables, constraints, and indexes."""
    bind = op.get_bind()
    for enum_type in ALL_ENUMS:
        enum_type.create(bind, checkfirst=True)

    # 1. organizations
    op.create_table(
        "organizations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("retention_days", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("default_language", meeting_language_enum, nullable=False, server_default="en"),
        sa.Column("time_zone", sa.String(length=64), nullable=False, server_default="Asia/Karachi"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("consent_text", sa.Text(), nullable=False, server_default=""),
        sa.CheckConstraint(
            "retention_days >= 0 AND retention_days <= 365",
            name="ck_organizations_retention_days_range",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_organizations"),
    )

    # 2. users
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=True),
        sa.Column("role", user_role_enum, nullable=False),
        sa.Column("department", sa.String(length=100), nullable=True),
        sa.Column("status", user_status_enum, nullable=False, server_default="INVITED"),
        sa.Column("failed_login_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "email_notifications", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="RESTRICT",
            name="fk_users_organization_id_organizations",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("id", "organization_id", name="uq_users_id_org"),
    )
    op.create_index("ix_users_email_lower_unique", "users", [sa.text("lower(email)")], unique=True)
    op.create_index("ix_users_org_id", "users", ["organization_id"], unique=False)

    # 3. auth_tokens
    op.create_table(
        "auth_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("purpose", token_purpose_enum, nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("token_hash", sa.String(length=128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_auth_tokens_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="CASCADE",
            name="fk_auth_tokens_user_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_auth_tokens"),
        sa.UniqueConstraint("token_hash", name="uq_auth_tokens_token_hash"),
    )
    op.create_index("ix_auth_tokens_session_id", "auth_tokens", ["session_id"], unique=False)
    op.create_index(
        "ix_auth_tokens_user_purpose", "auth_tokens", ["user_id", "purpose"], unique=False
    )

    # 4. meetings
    op.create_table(
        "meetings",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organizer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("agenda", sa.Text(), nullable=True),
        sa.Column("scheduled_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expected_minutes", sa.Integer(), nullable=False),
        sa.Column("language", meeting_language_enum, nullable=False),
        sa.Column("status", meeting_status_enum, nullable=False, server_default="SCHEDULED"),
        sa.Column("room_id", sa.String(length=100), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("consent_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("consent_confirmed_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="RESTRICT",
            name="fk_meetings_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["organizer_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_meetings_organizer_org",
        ),
        sa.ForeignKeyConstraint(
            ["consent_confirmed_by", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_meetings_consent_user_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_meetings"),
        sa.UniqueConstraint("id", "organization_id", name="uq_meetings_id_org"),
    )
    op.create_index(
        "ix_meetings_org_scheduled_desc",
        "meetings",
        ["organization_id", sa.text("scheduled_start DESC")],
        unique=False,
    )

    # 5. meeting_participants
    op.create_table(
        "meeting_participants",
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("notice_ack_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("first_joined_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_left_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_meeting_participants_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_meeting_participants_meeting_org",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="CASCADE",
            name="fk_meeting_participants_user_org",
        ),
        sa.PrimaryKeyConstraint("meeting_id", "user_id", name="pk_meeting_participants"),
    )
    op.create_index(
        "ix_meeting_participants_user_id", "meeting_participants", ["user_id"], unique=False
    )

    # 6. meeting_history
    op.create_table(
        "meeting_history",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("changed_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "changed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("changes", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_meeting_history_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_meeting_history_meeting_org",
        ),
        sa.ForeignKeyConstraint(
            ["changed_by", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_meeting_history_user_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_meeting_history"),
    )

    # 7. recordings
    op.create_table(
        "recordings",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source", recording_source_enum, nullable=False),
        sa.Column("file_path", sa.String(length=500), nullable=True),
        sa.Column("original_name", sa.String(length=255), nullable=True),
        sa.Column("format", sa.String(length=20), nullable=True),
        sa.Column("size_bytes", sa.BigInteger(), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("status", processing_status_enum, nullable=False),
        sa.Column("failed_stage", sa.String(length=50), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("incomplete", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("file_deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_recordings_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_recordings_meeting_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_recordings"),
        sa.UniqueConstraint("meeting_id", name="uq_recordings_meeting_id"),
        sa.UniqueConstraint("id", "organization_id", name="uq_recordings_id_org"),
    )

    # 8. recording_tracks
    op.create_table(
        "recording_tracks",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recording_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("file_path", sa.String(length=500), nullable=True),
        sa.Column("offset_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("complete", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_recording_tracks_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["recording_id", "organization_id"],
            ["recordings.id", "recordings.organization_id"],
            ondelete="CASCADE",
            name="fk_recording_tracks_recording_org",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_recording_tracks_user_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_recording_tracks"),
        sa.UniqueConstraint("id", "organization_id", name="uq_recording_tracks_id_org"),
    )

    # 9. processing_jobs
    op.create_table(
        "processing_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recording_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("stage", job_stage_enum, nullable=False),
        sa.Column("state", job_state_enum, nullable=False, server_default="QUEUED"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("model_info", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("timings", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_processing_jobs_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["recording_id", "organization_id"],
            ["recordings.id", "recordings.organization_id"],
            ondelete="CASCADE",
            name="fk_processing_jobs_recording_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_processing_jobs"),
    )

    # 10. transcript_segments
    op.create_table(
        "transcript_segments",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("speaker_label", sa.String(length=20), nullable=True),
        sa.Column("speaker_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("track_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("start_ms", sa.Integer(), nullable=False),
        sa.Column("end_ms", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("language", sa.String(length=10), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=True),
        sa.Column("is_overlap", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("words", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', coalesce(text, ''))", persisted=True),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_transcript_segments_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_transcript_segments_meeting_org",
        ),
        sa.ForeignKeyConstraint(
            ["speaker_user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_transcript_segments_speaker_user_org",
        ),
        sa.ForeignKeyConstraint(
            ["track_id", "organization_id"],
            ["recording_tracks.id", "recording_tracks.organization_id"],
            ondelete="SET NULL",
            name="fk_transcript_segments_track_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_transcript_segments"),
        sa.UniqueConstraint("id", "organization_id", name="uq_transcript_segments_id_org"),
        sa.UniqueConstraint("meeting_id", "seq", name="uq_transcript_segments_meeting_seq"),
    )
    op.create_index(
        "ix_transcript_segments_meeting_seq",
        "transcript_segments",
        ["meeting_id", "seq"],
        unique=False,
    )
    op.create_index(
        "ix_transcript_segments_search_vector",
        "transcript_segments",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )

    # 11. speaker_mappings
    op.create_table(
        "speaker_mappings",
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("speaker_label", sa.String(length=20), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("confirmed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_speaker_mappings_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_speaker_mappings_meeting_org",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_speaker_mappings_user_org",
        ),
        sa.PrimaryKeyConstraint("meeting_id", "speaker_label", name="pk_speaker_mappings"),
    )

    # 12. analysis_results
    op.create_table(
        "analysis_results",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("run_number", sa.Integer(), nullable=False),
        sa.Column("is_current", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("language", analysis_language_enum, nullable=False, server_default="en"),
        sa.Column("model_name", sa.String(length=100), nullable=False),
        sa.Column("model_version", sa.String(length=100), nullable=False),
        sa.Column("prompt_version", sa.String(length=50), nullable=False),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', coalesce(summary, ''))", persisted=True),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_analysis_results_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_analysis_results_meeting_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_analysis_results"),
        sa.UniqueConstraint("id", "organization_id", name="uq_analysis_results_id_org"),
    )
    op.create_index(
        "ix_analysis_results_search_vector",
        "analysis_results",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )

    # 13. decisions
    op.create_table(
        "decisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("analysis_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("statement", sa.Text(), nullable=False),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', coalesce(statement, ''))", persisted=True),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_decisions_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["analysis_id", "organization_id"],
            ["analysis_results.id", "analysis_results.organization_id"],
            ondelete="CASCADE",
            name="fk_decisions_analysis_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_decisions"),
    )
    op.create_index(
        "ix_decisions_search_vector",
        "decisions",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )

    # 14. risks
    op.create_table(
        "risks",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("analysis_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("raised_by_label", sa.String(length=20), nullable=True),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', coalesce(description, ''))", persisted=True),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_risks_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["analysis_id", "organization_id"],
            ["analysis_results.id", "analysis_results.organization_id"],
            ondelete="CASCADE",
            name="fk_risks_analysis_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_risks"),
    )
    op.create_index(
        "ix_risks_search_vector", "risks", ["search_vector"], unique=False, postgresql_using="gin"
    )

    # 15. tasks
    op.create_table(
        "tasks",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("analysis_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("suggested_owner_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("owner_reason", sa.Text(), nullable=True),
        sa.Column("owner_candidates", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("owner_needed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("status", task_status_enum, nullable=False),
        sa.Column("origin", task_origin_enum, nullable=False),
        sa.Column("reject_reason", sa.Text(), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed(
                "to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, ''))",
                persisted=True,
            ),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="RESTRICT",
            name="fk_tasks_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="CASCADE",
            name="fk_tasks_meeting_org",
        ),
        sa.ForeignKeyConstraint(
            ["analysis_id", "organization_id"],
            ["analysis_results.id", "analysis_results.organization_id"],
            ondelete="SET NULL",
            name="fk_tasks_analysis_org",
        ),
        sa.ForeignKeyConstraint(
            ["owner_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="RESTRICT",
            name="fk_tasks_owner_org",
        ),
        sa.ForeignKeyConstraint(
            ["suggested_owner_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_tasks_suggested_owner_org",
        ),
        sa.ForeignKeyConstraint(
            ["created_by", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_tasks_created_by_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_tasks"),
        sa.UniqueConstraint("id", "organization_id", name="uq_tasks_id_org"),
    )
    op.create_index("ix_tasks_owner_status", "tasks", ["owner_id", "status"], unique=False)
    op.create_index("ix_tasks_meeting_status", "tasks", ["meeting_id", "status"], unique=False)
    op.create_index("ix_tasks_status_created_at", "tasks", ["status", "created_at"], unique=False)
    op.create_index(
        "ix_tasks_search_vector", "tasks", ["search_vector"], unique=False, postgresql_using="gin"
    )

    # 16. source_refs
    op.create_table(
        "source_refs",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("item_type", source_item_type_enum, nullable=False),
        sa.Column("item_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("segment_id", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_source_refs_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["segment_id", "organization_id"],
            ["transcript_segments.id", "transcript_segments.organization_id"],
            ondelete="CASCADE",
            name="fk_source_refs_segment_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_source_refs"),
    )
    op.create_index("ix_source_refs_item", "source_refs", ["item_type", "item_id"], unique=False)

    # 17. task_history (append-only, DBR-07)
    op.create_table(
        "task_history",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("action", task_action_enum, nullable=False),
        sa.Column("old_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("new_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_task_history_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "organization_id"],
            ["tasks.id", "tasks.organization_id"],
            ondelete="CASCADE",
            name="fk_task_history_task_org",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_task_history_user_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_task_history"),
    )

    # 18. notifications
    op.create_table(
        "notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("type", notification_type_enum, nullable=False),
        sa.Column("message", sa.String(length=300), nullable=False),
        sa.Column("meeting_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_notifications_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="CASCADE",
            name="fk_notifications_user_org",
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id", "organization_id"],
            ["meetings.id", "meetings.organization_id"],
            ondelete="SET NULL",
            name="fk_notifications_meeting_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_notifications"),
    )
    op.create_index(
        "ix_notifications_user_read_at", "notifications", ["user_id", "read_at"], unique=False
    )

    # 19. audit_events (append-only, DBR-07)
    op.create_table(
        "audit_events",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("action", sa.String(length=80), nullable=False),
        sa.Column("object_type", sa.String(length=80), nullable=False),
        sa.Column("object_id", sa.String(length=120), nullable=True),
        sa.Column("object_label", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("details", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name="fk_audit_events_organization_id_organizations",
        ),
        sa.ForeignKeyConstraint(
            ["actor_id", "organization_id"],
            ["users.id", "users.organization_id"],
            ondelete="SET NULL",
            name="fk_audit_events_actor_org",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_audit_events"),
    )
    op.create_index(
        "ix_audit_events_org_created_desc",
        "audit_events",
        ["organization_id", sa.text("created_at DESC")],
        unique=False,
    )


def downgrade() -> None:
    """Drop all tables and PostgreSQL enum types in reverse dependency order."""
    op.drop_index("ix_audit_events_org_created_desc", table_name="audit_events")
    op.drop_table("audit_events")
    op.drop_index("ix_notifications_user_read_at", table_name="notifications")
    op.drop_table("notifications")
    op.drop_table("task_history")
    op.drop_index("ix_source_refs_item", table_name="source_refs")
    op.drop_table("source_refs")
    op.drop_index("ix_tasks_search_vector", table_name="tasks")
    op.drop_index("ix_tasks_status_created_at", table_name="tasks")
    op.drop_index("ix_tasks_meeting_status", table_name="tasks")
    op.drop_index("ix_tasks_owner_status", table_name="tasks")
    op.drop_table("tasks")
    op.drop_index("ix_risks_search_vector", table_name="risks")
    op.drop_table("risks")
    op.drop_index("ix_decisions_search_vector", table_name="decisions")
    op.drop_table("decisions")
    op.drop_index("ix_analysis_results_search_vector", table_name="analysis_results")
    op.drop_table("analysis_results")
    op.drop_table("speaker_mappings")
    op.drop_index("ix_transcript_segments_search_vector", table_name="transcript_segments")
    op.drop_index("ix_transcript_segments_meeting_seq", table_name="transcript_segments")
    op.drop_table("transcript_segments")
    op.drop_table("processing_jobs")
    op.drop_table("recording_tracks")
    op.drop_table("recordings")
    op.drop_table("meeting_history")
    op.drop_index("ix_meeting_participants_user_id", table_name="meeting_participants")
    op.drop_table("meeting_participants")
    op.drop_index("ix_meetings_org_scheduled_desc", table_name="meetings")
    op.drop_table("meetings")
    op.drop_index("ix_auth_tokens_user_purpose", table_name="auth_tokens")
    op.drop_index("ix_auth_tokens_session_id", table_name="auth_tokens")
    op.drop_table("auth_tokens")
    op.drop_index("ix_users_org_id", table_name="users")
    op.drop_index("ix_users_email_lower_unique", table_name="users")
    op.drop_table("users")
    op.drop_table("organizations")

    bind = op.get_bind()
    for enum_type in reversed(ALL_ENUMS):
        enum_type.drop(bind, checkfirst=True)
