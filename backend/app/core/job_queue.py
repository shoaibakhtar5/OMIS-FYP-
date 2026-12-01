"""Job queue interface used by the API to hand processing jobs to the AI worker.

CMP-04 (job queue), DD-02 (AI processing runs in a separate worker fed by a queue),
FR-SP-12 (jobs run in the background, in the order they were queued).

TBC-06 is provisionally Celery with Redis (docs/ISSUES.md item 21). The rest of the
API only sees the JobQueue interface, so the queue can be replaced later.

The message carries only the processing_jobs id. The worker reads everything else
from the database. The final message format is agreed with Member A (A-03 / B-02).
"""

import uuid
from abc import ABC, abstractmethod
from functools import lru_cache

from celery import Celery

from app.core.config import get_settings

# Must match worker/pipeline/tasks.py. The API sends the task by name, so it never
# imports worker code and the worker can run on another machine (NFR-SCL-01).
PROCESS_JOB_TASK_NAME = "omis.run_processing_job"
PROCESSING_QUEUE_NAME = "processing"


class JobQueue(ABC):
    """Puts processing jobs on the queue for the AI worker."""

    @abstractmethod
    def enqueue_processing_job(self, job_id: uuid.UUID) -> None:
        """Queue the processing_jobs row with this id for the worker."""


class CeleryJobQueue(JobQueue):
    """Celery + Redis implementation (TBC-06, provisional)."""

    def __init__(self, celery_app: Celery) -> None:
        self._celery_app = celery_app

    def enqueue_processing_job(self, job_id: uuid.UUID) -> None:
        self._celery_app.send_task(
            PROCESS_JOB_TASK_NAME,
            args=[str(job_id)],
            queue=PROCESSING_QUEUE_NAME,
        )


class FakeJobQueue(JobQueue):
    """In-memory queue for tests: records the job ids instead of sending them."""

    def __init__(self) -> None:
        self.enqueued: list[uuid.UUID] = []

    def enqueue_processing_job(self, job_id: uuid.UUID) -> None:
        self.enqueued.append(job_id)


@lru_cache
def get_job_queue() -> JobQueue:
    """FastAPI dependency returning the configured job queue."""
    settings = get_settings()
    celery_app = Celery("omis-api", broker=settings.redis_url)
    celery_app.conf.broker_connection_retry_on_startup = True
    return CeleryJobQueue(celery_app)
