"""Tests for the job queue interface (CMP-04, DD-02, FR-SP-12)."""

import uuid

from app.core.job_queue import (
    PROCESS_JOB_TASK_NAME,
    PROCESSING_QUEUE_NAME,
    CeleryJobQueue,
    FakeJobQueue,
)


class _RecordingCeleryApp:
    """Stands in for a Celery app and records send_task calls."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict]] = []

    def send_task(self, name: str, **kwargs) -> None:
        self.calls.append((name, kwargs))


def test_task_and_queue_names_match_the_worker():
    # The worker registers the same names (worker/pipeline/tasks.py).
    assert PROCESS_JOB_TASK_NAME == "omis.run_processing_job"
    assert PROCESSING_QUEUE_NAME == "processing"


def test_celery_job_queue_sends_only_the_job_id_by_task_name():
    app = _RecordingCeleryApp()
    job_id = uuid.uuid4()

    CeleryJobQueue(app).enqueue_processing_job(job_id)

    assert app.calls == [
        (PROCESS_JOB_TASK_NAME, {"args": [str(job_id)], "queue": PROCESSING_QUEUE_NAME})
    ]


def test_fake_job_queue_keeps_jobs_in_order():
    queue = FakeJobQueue()
    first, second = uuid.uuid4(), uuid.uuid4()

    queue.enqueue_processing_job(first)
    queue.enqueue_processing_job(second)

    assert queue.enqueued == [first, second]
