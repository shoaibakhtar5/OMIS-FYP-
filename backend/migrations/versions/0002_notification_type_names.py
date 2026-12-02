"""Rename notification types to the names in openapi.yaml (docs/ISSUES.md item 20).

MEETING_UPDATED -> MEETING_CHANGED, RECORDING_PROCESSED -> PROCESSING_FINISHED,
TASKS_PENDING_REVIEW -> REVIEW_WAITING. Existing rows keep their meaning: PostgreSQL
renames the enum value in place.

Revision ID: 0002_notification_type_names
Revises: 0001_initial_schema
Create Date: 2026-12-02 00:00:00+00:00

"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002_notification_type_names"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

RENAMES = [
    ("MEETING_UPDATED", "MEETING_CHANGED"),
    ("RECORDING_PROCESSED", "PROCESSING_FINISHED"),
    ("TASKS_PENDING_REVIEW", "REVIEW_WAITING"),
]


def upgrade() -> None:
    for old, new in RENAMES:
        op.execute(f"ALTER TYPE notification_type RENAME VALUE '{old}' TO '{new}'")


def downgrade() -> None:
    for old, new in RENAMES:
        op.execute(f"ALTER TYPE notification_type RENAME VALUE '{new}' TO '{old}'")
