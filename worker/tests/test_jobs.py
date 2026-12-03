"""Job and recording state changes (FR-SP-12, FR-MM-11, NFR-REL-04, retry limit)."""

import uuid

from sqlalchemy import text

from worker.jobs import (
    GAVE_UP,
    GAVE_UP_MESSAGE,
    SKIPPED,
    STARTED,
    fail_job,
    requeue_interrupted_jobs,
    start_job,
)
from worker.pipeline.tasks import NOT_IMPLEMENTED_MESSAGE, run_processing_job

MAX = 3


def _add_job(conn, state: str, *, stage="TRANSCRIBE_DIARIZE", attempts=0) -> uuid.UUID:
    recording_id = uuid.uuid4()
    conn.execute(
        text("INSERT INTO recordings (id, status) VALUES (:id, 'QUEUED')"), {"id": recording_id}
    )
    job_id = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO processing_jobs (id, recording_id, stage, state, attempts) "
            "VALUES (:id, :rid, :stage, :state, :attempts)"
        ),
        {"id": job_id, "rid": recording_id, "stage": stage, "state": state, "attempts": attempts},
    )
    return job_id


def _job(conn, job_id: uuid.UUID):
    return conn.execute(
        text("SELECT state, attempts, error FROM processing_jobs WHERE id = :id"),
        {"id": job_id},
    ).one()


def _recording(conn, job_id: uuid.UUID):
    return conn.execute(
        text(
            "SELECT r.status, r.failed_stage, r.error_message FROM recordings r "
            "JOIN processing_jobs j ON j.recording_id = r.id WHERE j.id = :id"
        ),
        {"id": job_id},
    ).one()


class _SavepointEngine:
    """Stands in for an Engine: begin() gives the test connection inside a savepoint."""

    def __init__(self, conn) -> None:
        self._conn = conn

    def begin(self):
        return _Savepoint(self._conn)


class _Savepoint:
    def __init__(self, conn) -> None:
        self._conn = conn

    def __enter__(self):
        self._savepoint = self._conn.begin_nested()
        return self._conn

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            self._savepoint.commit()
        else:
            self._savepoint.rollback()
        return False


def test_start_job_runs_a_queued_job_once_and_shows_the_stage(conn):
    job_id = _add_job(conn, "QUEUED")

    assert start_job(conn, job_id, max_attempts=MAX) == STARTED
    # A second message for the same job (a redelivery) is skipped.
    assert start_job(conn, job_id, max_attempts=MAX) == SKIPPED

    state, attempts, _ = _job(conn, job_id)
    assert (state, attempts) == ("RUNNING", 1)
    assert _recording(conn, job_id).status == "TRANSCRIBING"


def test_an_analysis_job_shows_analyzing(conn):
    job_id = _add_job(conn, "QUEUED", stage="ANALYZE")
    start_job(conn, job_id, max_attempts=MAX)
    assert _recording(conn, job_id).status == "ANALYZING"


def test_start_job_skips_finished_and_unknown_jobs(conn):
    for state in ("SUCCEEDED", "FAILED", "RUNNING"):
        assert start_job(conn, _add_job(conn, state), max_attempts=MAX) == SKIPPED
    assert start_job(conn, uuid.uuid4(), max_attempts=MAX) == SKIPPED


def test_fail_job_fails_the_recording_with_a_plain_message(conn):
    job_id = _add_job(conn, "RUNNING")

    fail_job(conn, job_id, error="boom", user_message="Something went wrong.")

    state, _, error = _job(conn, job_id)
    assert (state, error) == ("FAILED", "boom")
    assert tuple(_recording(conn, job_id)) == ("FAILED", "transcribe", "Something went wrong.")


def test_restart_requeues_only_jobs_left_running(conn):
    # NFR-REL-04: a job running when the worker stopped goes back to the queue.
    running = _add_job(conn, "RUNNING")
    queued = _add_job(conn, "QUEUED")
    finished = _add_job(conn, "SUCCEEDED")

    assert requeue_interrupted_jobs(conn) == [running]

    assert _job(conn, running).state == "QUEUED"
    assert _recording(conn, running).status == "QUEUED"
    assert _job(conn, queued).state == "QUEUED"
    assert _job(conn, finished).state == "SUCCEEDED"


def test_a_job_that_keeps_stopping_the_worker_fails_after_three_attempts(conn):
    job_id = _add_job(conn, "QUEUED")
    for attempt in range(1, MAX + 1):
        assert start_job(conn, job_id, max_attempts=MAX) == STARTED
        assert _job(conn, job_id).attempts == attempt
        requeue_interrupted_jobs(conn)  # the worker stopped and started again

    assert start_job(conn, job_id, max_attempts=MAX) == GAVE_UP

    state, attempts, error = _job(conn, job_id)
    assert (state, attempts) == ("FAILED", MAX)
    assert "3 attempts" in error
    assert tuple(_recording(conn, job_id)) == ("FAILED", "transcribe", GAVE_UP_MESSAGE)


def test_analysis_is_not_built_yet_so_its_job_fails_clearly(conn):
    job_id = _add_job(conn, "QUEUED", stage="ANALYZE")

    result = run_processing_job(_SavepointEngine(conn), str(job_id))

    assert result == "failed"
    state, attempts, _ = _job(conn, job_id)
    assert (state, attempts) == ("FAILED", 1)
    assert tuple(_recording(conn, job_id)) == ("FAILED", "analyze", NOT_IMPLEMENTED_MESSAGE)


def test_task_skips_a_job_that_is_not_queued(conn):
    job_id = _add_job(conn, "SUCCEEDED")
    assert run_processing_job(_SavepointEngine(conn), str(job_id)) == "skipped"
    assert _job(conn, job_id).state == "SUCCEEDED"


def test_task_drops_an_invalid_job_id(conn):
    assert run_processing_job(_SavepointEngine(conn), "not-a-uuid") == "invalid"
