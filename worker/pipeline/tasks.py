"""Celery task that runs one processing job (FR-SP-12, NFR-REL-04).

TRANSCRIBE_DIARIZE runs the speech stage (pipeline/speech.py). ANALYZE is built in
Step 4: until then it marks the job and its recording FAILED with a clear message,
so no recording is ever shown as analysed when it was not, and Retry (EP-21) runs
it again later. The original recording files are never changed.
"""

import logging
import uuid
from functools import lru_cache

from sqlalchemy import Engine, create_engine, text

from worker.adapters.speech import FasterWhisperTranscriber, PyannoteDiarizer
from worker.celery_app import PROCESS_JOB_TASK_NAME, app
from worker.config import get_worker_settings
from worker.jobs import GAVE_UP, SKIPPED, fail_job, start_job
from worker.pipeline.speech import SpeechModels, StageError, run_speech_stage

logger = logging.getLogger("omis.worker")

NOT_IMPLEMENTED_ERROR = "Analysis not implemented yet (Step 4)"
NOT_IMPLEMENTED_MESSAGE = "Automatic analysis is not available yet. Try again later."
UNEXPECTED_MESSAGE = "Transcription failed unexpectedly. Try again, or ask your administrator."


@lru_cache
def get_engine() -> Engine:
    """One database engine per worker process."""
    return create_engine(get_worker_settings().database_url, pool_pre_ping=True)


@lru_cache
def get_speech_models() -> SpeechModels:
    """The models stay loaded between jobs (loading takes longer than a short file)."""
    settings = get_worker_settings()
    return SpeechModels(
        transcriber=FasterWhisperTranscriber(
            settings.whisper_model, settings.whisper_compute_type, settings.whisper_model_dir
        ),
        diarizer=PyannoteDiarizer(settings.hf_token),
    )


def run_processing_job(
    engine: Engine,
    job_id_text: str,
    *,
    max_attempts: int = 3,
    models: SpeechModels | None = None,
    recordings_dir: str | None = None,
) -> str:
    """Run one job. Returns 'invalid', 'skipped', 'gave_up', 'succeeded' or 'failed'."""
    try:
        job_id = uuid.UUID(job_id_text)
    except ValueError:
        logger.error("Dropped message with an invalid job id: %r", job_id_text)
        return "invalid"

    with engine.begin() as conn:
        outcome = start_job(conn, job_id, max_attempts=max_attempts)
        stage = conn.execute(
            text("SELECT stage FROM processing_jobs WHERE id = :id"), {"id": job_id}
        ).scalar()
    if outcome == SKIPPED:
        logger.info("Job %s is not queued (unknown, running or finished); skipped", job_id)
        return "skipped"
    if outcome == GAVE_UP:
        logger.error("Job %s failed: started %d times without finishing", job_id, max_attempts)
        return "gave_up"

    logger.info("Job %s (%s) started", job_id, stage)
    if stage != "TRANSCRIBE_DIARIZE":
        with engine.begin() as conn:
            fail_job(
                conn, job_id, error=NOT_IMPLEMENTED_ERROR, user_message=NOT_IMPLEMENTED_MESSAGE
            )
        logger.warning("Job %s marked FAILED: %s", job_id, NOT_IMPLEMENTED_ERROR)
        return "failed"

    try:
        run_speech_stage(
            engine,
            job_id,
            models=models or get_speech_models(),
            recordings_dir=recordings_dir or get_worker_settings().recordings_dir,
        )
    except StageError as exc:
        with engine.begin() as conn:
            fail_job(conn, job_id, error=exc.error, user_message=exc.user_message)
        logger.warning("Job %s marked FAILED: %s", job_id, exc.error)
        return "failed"
    except Exception as exc:
        logger.exception("Job %s failed", job_id)
        with engine.begin() as conn:
            fail_job(conn, job_id, error=repr(exc)[:2000], user_message=UNEXPECTED_MESSAGE)
        return "failed"
    logger.info("Job %s succeeded", job_id)
    return "succeeded"


@app.task(name=PROCESS_JOB_TASK_NAME)
def process_job(job_id: str) -> None:
    """Entry point for messages on the processing queue."""
    run_processing_job(get_engine(), job_id, max_attempts=get_worker_settings().max_job_attempts)
