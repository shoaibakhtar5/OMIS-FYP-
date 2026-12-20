"""Celery application of the AI worker (CMP-04, CMP-05, DD-02).

TBC-06 is provisionally Celery with Redis (docs/ISSUES.md item 21).

Start it (inside Docker or WSL, not on native Windows):
    celery -A worker.celery_app worker --queues=processing --concurrency=1 -B

-B also runs Celery beat, which sends the hourly retention task (BR-16). Run only
one worker with -B, or the task is sent more than once.
"""

import logging

from celery import Celery
from celery.signals import celeryd_after_setup
from sqlalchemy import create_engine

from worker.config import get_worker_settings
from worker.jobs import requeue_interrupted_jobs

# Must match backend/app/core/job_queue.py.
PROCESS_JOB_TASK_NAME = "omis.run_processing_job"
PROCESSING_QUEUE_NAME = "processing"
# BR-16: delete recording files whose retention period has passed (worker/retention.py).
RETENTION_TASK_NAME = "omis.delete_expired_recording_files"
RETENTION_EVERY_SECONDS = 3600

logger = logging.getLogger("omis.worker")

settings = get_worker_settings()

app = Celery("omis-worker", broker=settings.redis_url, include=["worker.pipeline.tasks"])
app.conf.update(
    task_default_queue=PROCESSING_QUEUE_NAME,
    # NFR-REL-04: acknowledge a task only after it has finished, and put it back on
    # the queue if the process running it dies.
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    broker_transport_options={"visibility_timeout": settings.redis_visibility_timeout_seconds},
    # FR-SP-12: one job at a time, in the order queued. The worker takes no task
    # ahead of the one it is running.
    worker_concurrency=1,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
    # Results are kept in processing_jobs, not in Celery.
    task_ignore_result=True,
    # Celery beat (started with -B) sends the retention task every hour.
    beat_schedule={
        "delete-expired-recording-files": {
            "task": RETENTION_TASK_NAME,
            "schedule": RETENTION_EVERY_SECONDS,
        }
    },
)


@celeryd_after_setup.connect
def _requeue_jobs_interrupted_by_a_stop(**_kwargs) -> None:
    """NFR-REL-04: on start, put jobs left RUNNING by a stopped worker back on the queue.

    celeryd_after_setup runs after logging is set up and before the worker takes any
    task. If the database cannot be reached the worker stops with an error instead
    of starting without recovery.
    """
    engine = create_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            job_ids = requeue_interrupted_jobs(conn)
    finally:
        engine.dispose()

    for job_id in job_ids:
        app.send_task(PROCESS_JOB_TASK_NAME, args=[str(job_id)], queue=PROCESSING_QUEUE_NAME)
    logger.info("Requeued %d job(s) interrupted by a worker stop", len(job_ids))
