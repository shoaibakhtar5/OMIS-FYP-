"""Reading and updating processing_jobs and recordings from the worker (SDS Table 47).

The tables are owned by the backend migrations (backend/migrations). The worker uses
plain SQL so it does not import backend code and can run on another machine
(NFR-SCL-01).

These functions run without a user, across organizations: the worker is a system
process, not an API request, so DD-05 (organization from the authenticated user)
does not apply here. The job id alone identifies the row.

A job is started only while it is QUEUED. A second message for the same job (a
redelivery from Redis, or the restart recovery below) finds it RUNNING or finished
and is skipped, so a job is never run twice at the same time.

The frontend reads the processing status from recordings (EP-20), so every change
of a job also updates its recording: status, failed_stage and a plain-English
error_message (FR-MM-11, UI-02).
"""

import uuid

from sqlalchemy import Connection, text

from worker import notify

# Recording status while a job of this stage runs (SRS Figure 3).
RUNNING_STATUS = {"TRANSCRIBE_DIARIZE": "TRANSCRIBING", "ANALYZE": "ANALYZING"}
# failed_stage shown to the user when a job of this stage fails (EP-20).
FAILED_STAGE = {"TRANSCRIBE_DIARIZE": "transcribe", "ANALYZE": "analyze"}

GAVE_UP_ERROR = "Stopped after {n} attempts: the worker stopped while running this job"
GAVE_UP_MESSAGE = (
    "Processing stopped unexpectedly several times. Try again, or ask your administrator."
)

STARTED = "started"
SKIPPED = "skipped"
GAVE_UP = "gave_up"


def start_job(conn: Connection, job_id: uuid.UUID, *, max_attempts: int) -> str:
    """Start a QUEUED job: RUNNING, one more attempt, recording status updated.

    Returns SKIPPED if the job is unknown or not QUEUED, and GAVE_UP if it has
    already been started max_attempts times (each restart after a worker stop is
    an attempt): then the job and its recording are FAILED instead of being
    requeued forever (PR #22 review, decision of 2 December 2026).
    """
    job = conn.execute(
        text(
            "SELECT state, attempts, stage, recording_id FROM processing_jobs "
            "WHERE id = :job_id FOR UPDATE"
        ),
        {"job_id": job_id},
    ).first()
    if job is None or job.state != "QUEUED":
        return SKIPPED
    if job.attempts >= max_attempts:
        fail_job(
            conn,
            job_id,
            error=GAVE_UP_ERROR.format(n=job.attempts),
            user_message=GAVE_UP_MESSAGE,
        )
        return GAVE_UP

    conn.execute(
        text(
            "UPDATE processing_jobs "
            "SET state = 'RUNNING', attempts = attempts + 1, started_at = now(), "
            "finished_at = NULL, error = NULL "
            "WHERE id = :job_id"
        ),
        {"job_id": job_id},
    )
    conn.execute(
        text(
            "UPDATE recordings SET status = :status, failed_stage = NULL, error_message = NULL "
            "WHERE id = :recording_id"
        ),
        {"status": RUNNING_STATUS[job.stage], "recording_id": job.recording_id},
    )
    return STARTED


def _has_analysis(conn: Connection, recording_id: uuid.UUID) -> bool:
    """True when the recording's meeting already has a current analysis."""
    return conn.execute(
        text(
            "SELECT EXISTS (SELECT 1 FROM analysis_results a JOIN recordings r "
            "ON a.meeting_id = r.meeting_id AND a.organization_id = r.organization_id "
            "WHERE r.id = :recording_id AND a.is_current)"
        ),
        {"recording_id": recording_id},
    ).scalar_one()


def fail_job(conn: Connection, job_id: uuid.UUID, *, error: str, user_message: str) -> None:
    """Mark a job and its recording FAILED.

    error is the technical reason, kept on the job for the developers;
    user_message is shown to the user with the recording (UI-02).

    Exception: a re-run of the analysis (FR-MA-09) that fails leaves the meeting
    Ready. Its earlier analysis is still the current one, and marking the meeting
    Failed would hide it. The error stays on the job; the organizer can run the
    analysis again later.
    """
    job = conn.execute(
        text(
            "UPDATE processing_jobs "
            "SET state = 'FAILED', finished_at = now(), error = :error "
            "WHERE id = :job_id "
            "RETURNING stage, recording_id"
        ),
        {"job_id": job_id, "error": error},
    ).first()
    if job is None:
        return
    if job.stage == "ANALYZE" and _has_analysis(conn, job.recording_id):
        conn.execute(
            text(
                "UPDATE recordings SET status = 'READY', failed_stage = NULL, "
                "error_message = NULL WHERE id = :recording_id"
            ),
            {"recording_id": job.recording_id},
        )
        notify.notify_organizer(conn, job.recording_id, "PROCESSING_FINISHED", notify.FAILED)
        return
    conn.execute(
        text(
            "UPDATE recordings "
            "SET status = 'FAILED', failed_stage = :stage, error_message = :message "
            "WHERE id = :recording_id"
        ),
        {
            "stage": FAILED_STAGE[job.stage],
            "message": user_message,
            "recording_id": job.recording_id,
        },
    )
    notify.notify_organizer(conn, job.recording_id, "PROCESSING_FINISHED", notify.FAILED)


def requeue_interrupted_jobs(conn: Connection) -> list[uuid.UUID]:
    """Put every job left RUNNING back to QUEUED and return their ids (NFR-REL-04).

    Called once when the worker starts, before it takes any task. A job is RUNNING
    at that moment only if a worker stopped while running it. This is correct only
    while a single worker runs (docs/ISSUES.md item 21). The recording goes back to
    Queued too, so the user does not see a stage that is not running.
    """
    rows = conn.execute(
        text(
            "UPDATE processing_jobs SET state = 'QUEUED', started_at = NULL "
            "WHERE state = 'RUNNING' "
            "RETURNING id, recording_id"
        )
    ).all()
    if rows:
        conn.execute(
            text("UPDATE recordings SET status = 'QUEUED' WHERE id = ANY(:ids)"),
            {"ids": [row.recording_id for row in rows]},
        )
    return [row.id for row in rows]
