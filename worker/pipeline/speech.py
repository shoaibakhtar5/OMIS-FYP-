"""The TRANSCRIBE_DIARIZE stage for an uploaded recording (FR-SP-01 to FR-SP-05).

Convert -> transcribe -> diarize -> label each segment -> save. The recording
status follows SRS Figure 3: Transcribing (set by start_job), Diarizing, then
Awaiting Speaker Mapping. Live meetings (one track per person, no diarization) have
their own stage, pipeline/live.py, with the same transcriber.

Everything is written in one transaction at the end, so a failure never leaves half
a transcript. Transcripts are not edited after creation (BR-13): if a meeting
already has segments (a stage that finished, then was retried), they are kept.
"""

import json
import tempfile
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import Connection, Engine, text

from worker import notify
from worker.adapters.remote import RemoteServiceError
from worker.adapters.speech import Diarizer, Transcriber
from worker.pipeline.audio import to_wav
from worker.pipeline.merge import LabelledSegment, assign_speakers, renumber

SPEECH_SERVICE_DOWN = "The speech service is not available right now. Try again later."


class StageError(Exception):
    """A failure with a message the user can read (UI-02)."""

    def __init__(self, error: str, user_message: str) -> None:
        super().__init__(error)
        self.error = error
        self.user_message = user_message


@dataclass
class SpeechModels:
    transcriber: Transcriber
    diarizer: Diarizer


def _recording_of(conn: Connection, job_id: uuid.UUID):
    return conn.execute(
        text(
            "SELECT r.id, r.organization_id, r.meeting_id, r.source, r.file_path, m.language "
            "FROM processing_jobs j "
            "JOIN recordings r ON r.id = j.recording_id "
            "JOIN meetings m ON m.id = r.meeting_id AND m.organization_id = r.organization_id "
            "WHERE j.id = :job_id"
        ),
        {"job_id": job_id},
    ).one()


def run_speech_stage(
    engine: Engine,
    job_id: uuid.UUID,
    *,
    models: SpeechModels,
    recordings_dir: str,
    convert: Callable[[Path, Path], None] | None = None,
) -> None:
    """Run the stage for a job that start_job has just set RUNNING."""
    convert = convert or to_wav
    with engine.begin() as conn:
        rec = _recording_of(conn, job_id)
    if rec.source != "UPLOAD":
        raise StageError(  # pipeline/tasks.py sends live meetings to pipeline/live.py
            "Not an uploaded recording", "This recording cannot be processed here."
        )
    if not rec.file_path:
        raise StageError(
            "The recording file was deleted",
            "The recording file was deleted, so it cannot be processed.",
        )

    timings: dict[str, float] = {}
    try:
        transcript, turns = _run_models(engine, rec, models, recordings_dir, convert, timings)
    except RemoteServiceError as exc:  # SPEECH_PROVIDER=remote and the server is down
        raise StageError(str(exc), SPEECH_SERVICE_DOWN) from exc

    labelled = assign_speakers(transcript.segments, turns)
    model_info = {
        "transcriber": models.transcriber.describe(),
        "diarizer": models.diarizer.describe(),
        "language": transcript.language,
    }
    with engine.begin() as conn:
        _save(conn, rec, transcript.language, labelled)
        conn.execute(
            text(
                "UPDATE processing_jobs SET state = 'SUCCEEDED', finished_at = now(), "
                "model_info = CAST(:info AS jsonb), timings = CAST(:timings AS jsonb) "
                "WHERE id = :job_id"
            ),
            {"info": json.dumps(model_info), "timings": json.dumps(timings), "job_id": job_id},
        )
        conn.execute(
            text("UPDATE recordings SET status = 'AWAITING_SPEAKER_MAPPING' WHERE id = :id"),
            {"id": rec.id},
        )
        notify.notify_organizer(conn, rec.id, "PROCESSING_FINISHED", notify.STEP_FINISHED)


def _run_models(engine, rec, models: SpeechModels, recordings_dir, convert, timings):
    """Convert, transcribe and diarize in a temporary folder; returns the transcript
    and the speaker turns. timings gets the seconds of each step."""
    with tempfile.TemporaryDirectory(prefix="omis-") as tmp:
        clock = time.monotonic()
        wav = Path(tmp) / "audio.wav"
        convert(Path(recordings_dir) / rec.file_path, wav)
        timings["convertSeconds"] = round(time.monotonic() - clock, 1)

        clock = time.monotonic()
        transcript = models.transcriber.transcribe(wav, rec.language)
        timings["transcribeSeconds"] = round(time.monotonic() - clock, 1)
        if not transcript.segments:
            raise StageError("No speech found", "No speech was found in this recording.")

        with engine.begin() as conn:
            conn.execute(
                text("UPDATE recordings SET status = 'DIARIZING' WHERE id = :id"), {"id": rec.id}
            )
        clock = time.monotonic()
        turns = renumber(models.diarizer.diarize(wav))
        timings["diarizeSeconds"] = round(time.monotonic() - clock, 1)
    return transcript, turns


def _save(conn: Connection, rec, language: str, labelled: list[LabelledSegment]) -> None:
    already = conn.execute(
        text("SELECT 1 FROM transcript_segments WHERE meeting_id = :m LIMIT 1"),
        {"m": rec.meeting_id},
    ).first()
    if already:
        return
    conn.execute(
        text(
            "INSERT INTO transcript_segments (organization_id, meeting_id, seq, speaker_label, "
            "start_ms, end_ms, text, language, confidence, is_overlap) "
            "VALUES (:org, :meeting, :seq, :label, :start_ms, :end_ms, :text, :language, "
            ":confidence, :overlap)"
        ),
        [
            {
                "org": rec.organization_id,
                "meeting": rec.meeting_id,
                "seq": seq,
                "label": item.label,
                "start_ms": round(item.segment.start * 1000),
                "end_ms": round(item.segment.end * 1000),
                "text": item.segment.text,
                "language": language,
                "confidence": item.segment.confidence,
                "overlap": item.is_overlap,
            }
            for seq, item in enumerate(labelled, start=1)
        ],
    )
    # One row per label, not yet mapped to anyone (the organizer maps them, EP-25).
    for label in sorted({item.label for item in labelled}):
        conn.execute(
            text(
                "INSERT INTO speaker_mappings (meeting_id, speaker_label, organization_id, "
                "user_id, confirmed) VALUES (:m, :label, :org, NULL, false) "
                "ON CONFLICT DO NOTHING"
            ),
            {"m": rec.meeting_id, "label": label, "org": rec.organization_id},
        )
