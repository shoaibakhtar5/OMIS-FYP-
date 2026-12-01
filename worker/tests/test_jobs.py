"""Job state changes in processing_jobs (FR-SP-12, NFR-REL-04)."""

import uuid

from sqlalchemy import text

from worker.jobs import fail_job, requeue_interrupted_jobs, start_job
from worker.pipeline.tasks import NOT_IMPLEMENTED_ERROR, run_processing_job


def _add_job(conn, state: str) -> uuid.UUID:
    job_id = uuid.uuid4()
    conn.execute(
        text("INSERT INTO processing_jobs (id, state) VALUES (:id, :state)"),
        {"id": job_id, "state": state},
    )
    return job_id


def _job(conn, job_id: uuid.UUID):
    return conn.execute(
        text("SELECT state, attempts, error FROM processing_jobs WHERE id = :id"),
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


def test_start_job_runs_a_queued_job_once(conn):
    job_id = _add_job(conn, "QUEUED")

    assert start_job(conn, job_id) is True
    # A second message for the same job (a redelivery) is skipped.
    assert start_job(conn, job_id) is False

    state, attempts, _ = _job(conn, job_id)
    assert (state, attempts) == ("RUNNING", 1)


def test_start_job_skips_finished_and_unknown_jobs(conn):
    succeeded = _add_job(conn, "SUCCEEDED")
    failed = _add_job(conn, "FAILED")

    assert start_job(conn, succeeded) is False
    assert start_job(conn, failed) is False
    assert start_job(conn, uuid.uuid4()) is False


def test_fail_job_records_the_error(conn):
    job_id = _add_job(conn, "RUNNING")

    fail_job(conn, job_id, "boom")

    state, _, error = _job(conn, job_id)
    assert (state, error) == ("FAILED", "boom")


def test_restart_requeues_only_jobs_left_running(conn):
    # NFR-REL-04: a job running when the worker stopped goes back to the queue.
    running = _add_job(conn, "RUNNING")
    queued = _add_job(conn, "QUEUED")
    finished = _add_job(conn, "SUCCEEDED")

    assert requeue_interrupted_jobs(conn) == [running]

    assert _job(conn, running).state == "QUEUED"
    assert _job(conn, queued).state == "QUEUED"
    assert _job(conn, finished).state == "SUCCEEDED"


def test_requeued_job_runs_again_and_counts_attempts(conn):
    job_id = _add_job(conn, "QUEUED")
    start_job(conn, job_id)

    requeue_interrupted_jobs(conn)  # the worker stopped and started again

    assert start_job(conn, job_id) is True
    assert _job(conn, job_id).attempts == 2


def test_placeholder_task_marks_job_failed_not_succeeded(conn):
    job_id = _add_job(conn, "QUEUED")

    result = run_processing_job(_SavepointEngine(conn), str(job_id))

    assert result == "failed"
    state, attempts, error = _job(conn, job_id)
    assert (state, attempts, error) == ("FAILED", 1, NOT_IMPLEMENTED_ERROR)


def test_task_skips_a_job_that_is_not_queued(conn):
    job_id = _add_job(conn, "SUCCEEDED")

    assert run_processing_job(_SavepointEngine(conn), str(job_id)) == "skipped"
    assert _job(conn, job_id).state == "SUCCEEDED"


def test_task_drops_an_invalid_job_id(conn):
    assert run_processing_job(_SavepointEngine(conn), "not-a-uuid") == "invalid"
