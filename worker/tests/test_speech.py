"""The TRANSCRIBE_DIARIZE stage with fake models (FR-SP-01 to 05, SRS Figure 3).

No audio, FFmpeg or model is needed: the converter and both models are fakes.
"""

import json
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text

from worker.adapters.speech import Diarizer, SpeakerTurn, TextSegment, Transcriber, Transcript
from worker.pipeline import speech
from worker.pipeline.speech import SpeechModels
from worker.pipeline.tasks import UNEXPECTED_MESSAGE, run_processing_job
from worker.tests.test_jobs import _SavepointEngine

ORG = uuid.uuid4()
ORGANIZER = uuid.uuid4()


class FakeTranscriber(Transcriber):
    def __init__(self, segments) -> None:
        self.segments = segments
        self.languages: list[str] = []

    def transcribe(self, wav_path: Path, language: str) -> Transcript:
        self.languages.append(language)
        return Transcript(
            language="ur" if language == "mixed" else language, segments=self.segments
        )

    def describe(self) -> str:
        return "fake whisper"


class FakeDiarizer(Diarizer):
    def __init__(self, turns, conn=None) -> None:
        self.turns = turns
        self.conn = conn
        self.status_while_running = None

    def diarize(self, wav_path: Path) -> list[SpeakerTurn]:
        if self.conn is not None:
            self.status_while_running = self.conn.execute(
                text("SELECT status FROM recordings")
            ).scalar()
        return self.turns

    def describe(self) -> str:
        return "fake pyannote"


class BrokenDiarizer(FakeDiarizer):
    def diarize(self, wav_path: Path) -> list[SpeakerTurn]:
        raise RuntimeError("out of memory")


SEGMENTS = [
    TextSegment(0.0, 2.5, "Assalam o alaikum, let's start.", 0.9),
    TextSegment(2.5, 6.0, "The report is ready.", 0.4),
    TextSegment(6.0, 8.0, "Good, send it today.", 0.8),
]
TURNS = [
    SpeakerTurn(0.0, 2.6, "SPEAKER_04"),
    SpeakerTurn(2.6, 6.0, "SPEAKER_01"),
    SpeakerTurn(6.0, 8.0, "SPEAKER_04"),
]


def _upload_job(conn, *, source="UPLOAD", language="mixed", file_path="abc/audio.mp3"):
    meeting_id, recording_id, job_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO meetings (id, organization_id, organizer_id, language) "
            "VALUES (:id, :org, :organizer, :lang)"
        ),
        {"id": meeting_id, "org": ORG, "organizer": ORGANIZER, "lang": language},
    )
    conn.execute(
        text(
            "INSERT INTO recordings (id, organization_id, meeting_id, source, file_path, status) "
            "VALUES (:id, :org, :m, :source, :path, 'QUEUED')"
        ),
        {"id": recording_id, "org": ORG, "m": meeting_id, "source": source, "path": file_path},
    )
    conn.execute(
        text(
            "INSERT INTO processing_jobs (id, recording_id, stage, state) "
            "VALUES (:id, :rid, 'TRANSCRIBE_DIARIZE', 'QUEUED')"
        ),
        {"id": job_id, "rid": recording_id},
    )
    return meeting_id, job_id


@pytest.fixture(autouse=True)
def converted(monkeypatch):
    """No FFmpeg in tests: record what would have been converted."""
    calls = []
    monkeypatch.setattr(speech, "to_wav", lambda src, dst: calls.append(src))
    return calls


def _run(conn, job_id, models):
    return run_processing_job(
        _SavepointEngine(conn), str(job_id), models=models, recordings_dir="/rec"
    )


def _recording(conn):
    return conn.execute(text("SELECT status, failed_stage, error_message FROM recordings")).one()


def test_an_upload_is_transcribed_labelled_and_waits_for_speaker_mapping(conn, converted):
    meeting_id, job_id = _upload_job(conn)
    transcriber = FakeTranscriber(SEGMENTS)
    diarizer = FakeDiarizer(TURNS, conn=conn)

    result = _run(conn, job_id, SpeechModels(transcriber, diarizer))

    assert result == "succeeded"
    assert converted == [Path("/rec/abc/audio.mp3")]
    assert transcriber.languages == ["mixed"]  # the meeting's language setting
    assert diarizer.status_while_running == "DIARIZING"  # SRS Figure 3
    assert tuple(_recording(conn)) == ("AWAITING_SPEAKER_MAPPING", None, None)

    rows = conn.execute(
        text(
            "SELECT seq, speaker_label, start_ms, end_ms, text, language, confidence "
            "FROM transcript_segments WHERE meeting_id = :m ORDER BY seq"
        ),
        {"m": meeting_id},
    ).all()
    assert [tuple(r) for r in rows] == [
        (1, "SPEAKER_00", 0, 2500, "Assalam o alaikum, let's start.", "ur", 0.9),
        (2, "SPEAKER_01", 2500, 6000, "The report is ready.", "ur", 0.4),
        (3, "SPEAKER_00", 6000, 8000, "Good, send it today.", "ur", 0.8),
    ]
    mappings = conn.execute(
        text("SELECT speaker_label, user_id, confirmed FROM speaker_mappings ORDER BY 1")
    ).all()
    assert [tuple(m) for m in mappings] == [
        ("SPEAKER_00", None, False),
        ("SPEAKER_01", None, False),
    ]

    job = conn.execute(text("SELECT state, model_info, timings FROM processing_jobs")).one()
    assert job.state == "SUCCEEDED"
    info = job.model_info if isinstance(job.model_info, dict) else json.loads(job.model_info)
    assert info["transcriber"] == "fake whisper"
    assert set(job.timings) == {"convertSeconds", "transcribeSeconds", "diarizeSeconds"}


def test_a_recording_without_speech_fails_with_a_clear_message(conn):
    _, job_id = _upload_job(conn)
    result = _run(conn, job_id, SpeechModels(FakeTranscriber([]), FakeDiarizer(TURNS)))
    assert result == "failed"
    assert tuple(_recording(conn)) == (
        "FAILED",
        "transcribe",
        "No speech was found in this recording.",
    )
    assert conn.execute(text("SELECT count(*) FROM transcript_segments")).scalar() == 0


def _notifications(conn):
    rows = conn.execute(text("SELECT user_id, type, message, meeting_id FROM notifications"))
    return [tuple(r) for r in rows]


def test_the_organizer_is_told_when_a_step_or_the_processing_ends(conn, converted):
    """FR-NT-01: processing ends for the organizer, with no meeting content (FR-NT-04)."""
    meeting_id, job_id = _upload_job(conn)
    _run(conn, job_id, SpeechModels(FakeTranscriber(SEGMENTS), FakeDiarizer(TURNS)))
    step_finished = "A recording has finished a processing step."
    assert _notifications(conn) == [(ORGANIZER, "PROCESSING_FINISHED", step_finished, meeting_id)]

    conn.execute(text("DELETE FROM notifications"))
    _, failing = _upload_job(conn)
    _run(conn, failing, SpeechModels(FakeTranscriber([]), FakeDiarizer(TURNS)))
    [(user, kind, message, _meeting)] = _notifications(conn)
    assert (user, kind, message) == (
        ORGANIZER,
        "PROCESSING_FINISHED",
        "A recording could not be processed.",
    )


def test_a_model_error_fails_the_stage_and_saves_nothing(conn):
    _, job_id = _upload_job(conn)
    result = _run(conn, job_id, SpeechModels(FakeTranscriber(SEGMENTS), BrokenDiarizer([])))
    assert result == "failed"
    assert tuple(_recording(conn)) == (
        "FAILED",
        "transcribe",
        UNEXPECTED_MESSAGE["TRANSCRIBE_DIARIZE"],
    )
    assert "out of memory" in conn.execute(text("SELECT error FROM processing_jobs")).scalar()
    assert conn.execute(text("SELECT count(*) FROM transcript_segments")).scalar() == 0  # BR-13


def test_live_meetings_are_not_processed_here_yet(conn):
    _, live_job = _upload_job(conn, source="LIVE")
    models = SpeechModels(FakeTranscriber(SEGMENTS), FakeDiarizer(TURNS))
    assert _run(conn, live_job, models) == "failed"
    assert _recording(conn).error_message == "Processing of live meetings is not available yet."


def test_an_existing_transcript_is_never_replaced(conn):
    """BR-13: a retried stage keeps the segments a finished run already wrote."""
    meeting_id, job_id = _upload_job(conn)
    conn.execute(
        text(
            "INSERT INTO transcript_segments (organization_id, meeting_id, seq, speaker_label, "
            "start_ms, end_ms, text, is_overlap) "
            "VALUES (:org, :m, 1, 'SPEAKER_00', 0, 1000, 'first run', false)"
        ),
        {"org": ORG, "m": meeting_id},
    )
    result = _run(conn, job_id, SpeechModels(FakeTranscriber(SEGMENTS), FakeDiarizer(TURNS)))
    assert result == "succeeded"
    texts = conn.execute(text("SELECT text FROM transcript_segments")).scalars().all()
    assert texts == ["first run"]
