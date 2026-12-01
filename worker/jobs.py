"""Reading and updating processing_jobs rows from the worker (SDS Table 47).

The table is owned by the backend migrations (backend/migrations). The worker uses
plain SQL so it does not import backend code and can run on another machine
(NFR-SCL-01).

These functions run without a user, across organizations: the worker is a system
process, not an API request, so DD-05 (organization from the authenticated user)
does not apply here. The job id alone identifies the row.

A job is started only while it is QUEUED. A second message for the same job (a
redelivery from Redis, or the restart recovery below) finds it RUNNING or finished
and is skipped, so a job is never run twice at the same time.
"""

import uuid

from sqlalchemy import Connection, text


def start_job(conn: Connection, job_id: uuid.UUID) -> bool:
    """Mark a QUEUED job as RUNNING. Return False if it is not QUEUED (skip it)."""
    row = conn.execute(
        text(
            "UPDATE processing_jobs "
            "SET state = 'RUNNING', attempts = attempts + 1, started_at = now(), "
            "finished_at = NULL, error = NULL "
            "WHERE id = :job_id AND state = 'QUEUED' "
            "RETURNING id"
        ),
        {"job_id": job_id},
    ).first()
    return row is not None


def fail_job(conn: Connection, job_id: uuid.UUID, error: str) -> None:
    """Mark a job as FAILED with an error message."""
    conn.execute(
        text(
            "UPDATE processing_jobs "
            "SET state = 'FAILED', finished_at = now(), error = :error "
            "WHERE id = :job_id"
        ),
        {"job_id": job_id, "error": error},
    )


def requeue_interrupted_jobs(conn: Connection) -> list[uuid.UUID]:
    """Put every job left RUNNING back to QUEUED and return their ids (NFR-REL-04).

    Called once when the worker starts, before it takes any task. A job is RUNNING
    at that moment only if a worker stopped while running it. This is correct only
    while a single worker runs (docs/ISSUES.md item 17).
    """
    rows = conn.execute(
        text(
            "UPDATE processing_jobs SET state = 'QUEUED', started_at = NULL "
            "WHERE state = 'RUNNING' "
            "RETURNING id"
        )
    ).all()
    return [row.id for row in rows]
