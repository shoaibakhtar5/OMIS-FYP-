"""Queue settings that FR-SP-12 and NFR-REL-04 depend on."""

import pytest
from pydantic import ValidationError

from worker.celery_app import PROCESS_JOB_TASK_NAME, PROCESSING_QUEUE_NAME, app
from worker.config import MAX_RECORDING_SECONDS, WorkerSettings


def test_task_and_queue_names_match_the_api():
    # The API sends the task by these names (backend/app/core/job_queue.py).
    assert PROCESS_JOB_TASK_NAME == "omis.run_processing_job"
    assert PROCESSING_QUEUE_NAME == "processing"


def test_task_is_registered_under_the_shared_name():
    import worker.pipeline.tasks  # noqa: F401  (registers the task)

    assert PROCESS_JOB_TASK_NAME in app.tasks


def test_task_is_acknowledged_only_after_it_finishes():
    # NFR-REL-04
    assert app.conf.task_acks_late is True
    assert app.conf.task_reject_on_worker_lost is True


def test_one_job_at_a_time_in_queue_order():
    # FR-SP-12
    assert app.conf.worker_concurrency == 1
    assert app.conf.worker_prefetch_multiplier == 1
    assert app.conf.task_default_queue == PROCESSING_QUEUE_NAME


def test_visibility_timeout_is_longer_than_the_longest_recording():
    timeout = app.conf.broker_transport_options["visibility_timeout"]
    assert timeout > MAX_RECORDING_SECONDS


def test_visibility_timeout_of_three_hours_or_less_is_refused():
    with pytest.raises(ValidationError):
        WorkerSettings(redis_visibility_timeout_seconds=MAX_RECORDING_SECONDS)
