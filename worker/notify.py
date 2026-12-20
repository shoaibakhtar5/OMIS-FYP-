"""In-app notifications the worker creates (FR-NT-01).

- PROCESSING_FINISHED: processing of a recording ended (a step finished, the whole
  pipeline finished, or it failed), for the meeting's organizer.
- REVIEW_WAITING: the analysis created suggested tasks, for the organizer, who
  reviews them (UC-16 step 4).

The message is short and generic, with the meeting id to open: never the title,
summary, transcript, decisions or risks (FR-NT-04). The backend has the same rule
(backend/app/services/notification_service.py). Written in the caller's transaction,
so a notification is saved together with the status it reports.
"""

import uuid

from sqlalchemy import Connection, text

STEP_FINISHED = "A recording has finished a processing step."
FINISHED = "A recording has finished processing."
FAILED = "A recording could not be processed."
REVIEW_WAITING = "Tasks are waiting for your review."


def notify_organizer(conn: Connection, recording_id: uuid.UUID, kind: str, message: str) -> None:
    """One notification for the organizer of the recording's meeting."""
    conn.execute(
        text(
            "INSERT INTO notifications "
            "(id, organization_id, user_id, type, message, meeting_id, created_at) "
            "SELECT :id, m.organization_id, m.organizer_id, :kind, :message, m.id, now() "
            "FROM recordings r JOIN meetings m "
            "ON m.id = r.meeting_id AND m.organization_id = r.organization_id "
            "WHERE r.id = :recording_id"
        ),
        {"id": uuid.uuid4(), "kind": kind, "message": message, "recording_id": recording_id},
    )
