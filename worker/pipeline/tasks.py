"""Celery task that runs one processing job (FR-SP-12, NFR-REL-04).

PLACEHOLDER: the pipeline stages are built in B-02. Until then the task marks the
job FAILED with a clear message, so no recording is ever shown as processed when it
was not. The original recording files are not touched.
"""

import logging
import uuid
from functools import lru_cache

from sqlalchemy import Engine, create_engine

from worker.celery_app import PROCESS_JOB_TASK_NAME, app
from worker.config import get_worker_settings
from worker.jobs import fail_job, start_job

logger = logging.getLogger("omis.worker")

NOT_IMPLEMENTED_ERROR = "Processing pipeline not implemented yet (B-02)"


@lru_cache
def get_engine() -> Engine:
    """One database engine per worker process."""
    return create_engine(get_worker_settings().database_url, pool_pre_ping=True)


def run_processing_job(engine: Engine, job_id_text: str) -> str:
    """Run one job. Returns what happened: 'invalid', 'skipped' or 'failed'."""
    try:
        job_id = uuid.UUID(job_id_text)
    except ValueError:
        logger.error("Dropped message with an invalid job id: %r", job_id_text)
        return "invalid"

    with engine.begin() as conn:
        if not start_job(conn, job_id):
            logger.info("Job %s is not queued (unknown, running or finished); skipped", job_id)
            return "skipped"

    logger.info("Job %s started", job_id)
    # B-02: the pipeline stages run here.
    with engine.begin() as conn:
        fail_job(conn, job_id, NOT_IMPLEMENTED_ERROR)
    logger.warning("Job %s marked FAILED: %s", job_id, NOT_IMPLEMENTED_ERROR)
    return "failed"


@app.task(name=PROCESS_JOB_TASK_NAME)
def process_job(job_id: str) -> None:
    """Entry point for messages on the processing queue."""
    run_processing_job(get_engine(), job_id)
