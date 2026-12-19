"""Celery task that runs one processing job (FR-SP-12, NFR-REL-04).

TRANSCRIBE_DIARIZE runs the speech stage (pipeline/speech.py); ANALYZE runs the
analysis stage (pipeline/analysis.py). A failed stage marks the job and its
recording FAILED with a message the user can read; Retry (EP-21) runs it again.
The original recording files are never changed.
"""

import logging
import time
import uuid
from functools import lru_cache

from sqlalchemy import Engine, create_engine, text

from worker.adapters.llm import LanguageModel, make_language_model
from worker.adapters.remote import RemoteService
from worker.adapters.speech import (
    FasterWhisperTranscriber,
    PyannoteDiarizer,
    RemoteDiarizer,
    RemoteTranscriber,
)
from worker.celery_app import (
    PROCESS_JOB_TASK_NAME,
    PROCESSING_QUEUE_NAME,
    RETENTION_TASK_NAME,
    app,
)
from worker.config import get_worker_settings
from worker.jobs import GAVE_UP, SKIPPED, fail_job, start_job
from worker.pipeline.analysis import run_analysis_stage
from worker.pipeline.live import run_live_stage
from worker.pipeline.speech import SpeechModels, StageError, run_speech_stage
from worker.retention import delete_expired_recordings

logger = logging.getLogger("omis.worker")

UNEXPECTED_MESSAGE = {
    "TRANSCRIBE_DIARIZE": (
        "Transcription failed unexpectedly. Try again, or ask your administrator."
    ),
    "ANALYZE": "The analysis failed unexpectedly. Try again, or ask your administrator.",
}


@lru_cache
def get_engine() -> Engine:
    """One database engine per worker process."""
    return create_engine(get_worker_settings().database_url, pool_pre_ping=True)


@lru_cache
def get_speech_models() -> SpeechModels:
    """The models stay loaded between jobs (loading takes longer than a short file)."""
    return make_speech_models(get_worker_settings())


def make_speech_models(settings) -> SpeechModels:
    """The speech models the settings choose (SPEECH_PROVIDER)."""
    if settings.speech_provider == "remote":
        service = RemoteService(
            settings.speech_base_url or settings.llm_base_url,
            auth_user=settings.llm_auth_user,
            auth_password=settings.llm_auth_password,
            timeout_seconds=settings.speech_timeout_seconds,
        )
        return SpeechModels(RemoteTranscriber(service), RemoteDiarizer(service))
    if settings.speech_provider != "local":
        raise ValueError(f"Unknown SPEECH_PROVIDER: {settings.speech_provider!r}")
    return SpeechModels(
        transcriber=FasterWhisperTranscriber(
            settings.whisper_model, settings.whisper_compute_type, settings.whisper_model_dir
        ),
        diarizer=PyannoteDiarizer(settings.hf_token),
    )


@lru_cache
def get_language_model() -> LanguageModel:
    return make_language_model(get_worker_settings())


def run_processing_job(
    engine: Engine,
    job_id_text: str,
    *,
    max_attempts: int = 3,
    models: SpeechModels | None = None,
    recordings_dir: str | None = None,
    language_model: LanguageModel | None = None,
    sleep=None,
    send_job=None,
) -> str:
    """Run one job. Returns 'invalid', 'skipped', 'gave_up', 'succeeded' or 'failed'."""
    try:
        job_id = uuid.UUID(job_id_text)
    except ValueError:
        logger.error("Dropped message with an invalid job id: %r", job_id_text)
        return "invalid"

    with engine.begin() as conn:
        outcome = start_job(conn, job_id, max_attempts=max_attempts)
        stage, source = conn.execute(
            text(
                "SELECT j.stage, r.source FROM processing_jobs j "
                "JOIN recordings r ON r.id = j.recording_id WHERE j.id = :id"
            ),
            {"id": job_id},
        ).one_or_none() or (None, None)
    if outcome == SKIPPED:
        logger.info("Job %s is not queued (unknown, running or finished); skipped", job_id)
        return "skipped"
    if outcome == GAVE_UP:
        logger.error("Job %s failed: started %d times without finishing", job_id, max_attempts)
        return "gave_up"

    logger.info("Job %s (%s) started", job_id, stage)
    try:
        if stage == "ANALYZE":
            run_analysis_stage(
                engine,
                job_id,
                model=language_model or get_language_model(),
                max_chars=get_worker_settings().llm_part_chars,
                sleep=sleep or time.sleep,
            )
        elif source == "LIVE":  # one track per participant (FR-SP-16)
            run_live_stage(
                engine,
                job_id,
                transcriber=(models or get_speech_models()).transcriber,
                recordings_dir=recordings_dir or get_worker_settings().recordings_dir,
                send_job=send_job or queue_job,
            )
        else:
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
            fail_job(conn, job_id, error=repr(exc)[:2000], user_message=UNEXPECTED_MESSAGE[stage])
        return "failed"
    logger.info("Job %s succeeded", job_id)
    return "succeeded"


def queue_job(job_id: uuid.UUID) -> None:
    """Put a job the worker created itself (the analysis after a live meeting's
    transcript) on the processing queue."""
    app.send_task(PROCESS_JOB_TASK_NAME, args=[str(job_id)], queue=PROCESSING_QUEUE_NAME)


@app.task(name=PROCESS_JOB_TASK_NAME)
def process_job(job_id: str) -> None:
    """Entry point for messages on the processing queue."""
    run_processing_job(get_engine(), job_id, max_attempts=get_worker_settings().max_job_attempts)


@app.task(name=RETENTION_TASK_NAME)
def delete_expired_recording_files() -> int:
    """BR-16: delete the files of recordings past their retention period."""
    with get_engine().begin() as conn:
        deleted = delete_expired_recordings(conn, get_worker_settings().recordings_dir)
    if deleted:
        logger.info("Retention deleted the files of %d recording(s)", deleted)
    return deleted
