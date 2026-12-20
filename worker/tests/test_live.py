"""The transcription stage for a live meeting (FR-SP-16, FR-SP-14, FR-MM-10).

No audio, FFmpeg or model: the converter writes the track's file name into the
"wav", and the fake transcriber answers the segments scripted for that file.
"""

import uuid
from pathlib import Path

import pytest
from sqlalchemy import text

from worker.adapters.speech import TextSegment, Transcriber, Transcript
from worker.pipeline.live import LiveSegment, Track, merge, place
from worker.pipeline.tasks import run_processing_job
from worker.tests.test_jobs import _SavepointEngine

ORG = uuid.uuid4()
ORGANIZER = uuid.uuid4()
SARA = uuid.uuid4()
ALI = uuid.uuid4()


class TrackTranscriber(Transcriber):
    def __init__(self, by_file: dict[str, list[TextSegment]]) -> None:
        self.by_file = by_file
        self.languages: list[str] = []

    def transcribe(self, wav: Path, language: str) -> Transcript:
        self.languages.append(language)
        return Transcript("en", self.by_file.get(wav.read_text(), []))

    def describe(self) -> dict:
        return {"name": "fake whisper"}


def _convert(src: Path, dst: Path) -> None:
    dst.write_text(src.name)


@pytest.fixture(autouse=True)
def no_ffmpeg(monkeypatch):
    monkeypatch.setattr("worker.pipeline.live.to_wav", _convert)


def _live_job(conn, tracks):
    """A live meeting that has ended, with its track files; returns the job id."""
    meeting, recording, job = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO meetings (id, organization_id, organizer_id, language) "
            "VALUES (:m, :org, :organizer, 'mixed')"
        ),
        {"m": meeting, "org": ORG, "organizer": ORGANIZER},
    )
    conn.execute(
        text(
            "INSERT INTO recordings (id, organization_id, meeting_id, source, status) "
            "VALUES (:r, :org, :m, 'LIVE', 'QUEUED')"
        ),
        {"r": recording, "org": ORG, "m": meeting},
    )
    conn.execute(
        text(
            "INSERT INTO processing_jobs (id, organization_id, recording_id, stage, state) "
            "VALUES (:j, :org, :r, 'TRANSCRIBE_DIARIZE', 'QUEUED')"
        ),
        {"j": job, "org": ORG, "r": recording},
    )
    for user_id, name, offset_ms, complete in tracks:
        conn.execute(
            text(
                "INSERT INTO recording_tracks (id, organization_id, recording_id, user_id, "
                "file_path, offset_ms, complete) VALUES (:id, :org, :r, :u, :path, :offset, :ok)"
            ),
            {
                "id": uuid.uuid4(),
                "org": ORG,
                "r": recording,
                "u": user_id,
                "path": f"{recording.hex}/{name}",
                "offset": offset_ms,
                "ok": complete,
            },
        )
    return meeting, recording, job


def _run(conn, job, transcriber, sent):
    return run_processing_job(
        _SavepointEngine(conn),
        str(job),
        models=type("Models", (), {"transcriber": transcriber})(),
        recordings_dir="/rec",
        send_job=sent.append,
    )


def _rows(conn, sql, **params):
    return conn.execute(text(sql), params).all()


# ---- the merge rule ------------------------------------------------------------------


def test_a_track_is_moved_by_its_offset_and_tagged_with_its_owner():
    track = Track(SARA, "x/sara.ogg", offset_ms=90_000)

    placed = place(track, [TextSegment(1.0, 3.0, "Hello."), TextSegment(4, 5, "  ")], "en")

    assert placed == [LiveSegment(SARA, 91.0, 93.0, "Hello.", None, "en")]


def test_tracks_are_merged_in_time_order_and_overlaps_are_marked():
    segments = [
        LiveSegment(ALI, 2.0, 6.0, "Ali talks.", 0.9, "en"),
        LiveSegment(SARA, 0.0, 2.2, "Sara starts.", 0.9, "en"),  # 0.2 s with Ali: too short
        LiveSegment(SARA, 5.0, 8.0, "Sara again.", 0.9, "en"),  # 1 s with Ali
        LiveSegment(SARA, 7.5, 9.0, "Sara alone.", 0.9, "en"),  # her own speech only
    ]

    merged = merge(segments)

    assert [(s.text, s.is_overlap) for s in merged] == [
        ("Sara starts.", False),
        ("Ali talks.", True),
        ("Sara again.", True),
        ("Sara alone.", False),
    ]


# ---- the stage -----------------------------------------------------------------------


def test_each_track_is_transcribed_and_merged_then_the_analysis_is_queued(conn):
    meeting, recording, job = _live_job(
        conn,
        [
            (SARA, "sara-1.ogg", 0, True),
            (ALI, "ali.ogg", 2_000, True),
            (SARA, "sara-2.ogg", 60_000, True),  # Sara rejoined (FR-MM-10)
            (ALI, "ali-lost.ogg", 30_000, False),  # the recorder failed (UC-24 4.a)
        ],
    )
    transcriber = TrackTranscriber(
        {
            "sara-1.ogg": [TextSegment(0.0, 3.0, "Let's start.", 0.9)],
            "ali.ogg": [TextSegment(0.5, 2.0, "The report is ready.", 0.8)],
            "sara-2.ogg": [TextSegment(1.0, 2.0, "I am back.", 0.7)],
            "ali-lost.ogg": [TextSegment(0.0, 1.0, "Never transcribed.", 0.9)],
        }
    )
    sent = []

    assert _run(conn, job, transcriber, sent) == "succeeded"

    assert transcriber.languages == ["mixed", "mixed", "mixed"]  # the meeting's setting
    segments = _rows(
        conn,
        "SELECT seq, speaker_label, speaker_user_id, start_ms, end_ms, text, is_overlap "
        "FROM transcript_segments WHERE meeting_id = :m ORDER BY seq",
        m=meeting,
    )
    assert [tuple(s) for s in segments] == [
        (1, None, SARA, 0, 3000, "Let's start.", True),  # 0.5 s together:
        (2, None, ALI, 2500, 4000, "The report is ready.", True),  # both are marked
        (3, None, SARA, 61000, 62000, "I am back.", False),
    ]
    assert _rows(conn, "SELECT * FROM speaker_mappings") == []  # no mapping for live

    finished = _rows(conn, "SELECT state, model_info FROM processing_jobs WHERE id = :j", j=job)
    assert finished[0].state == "SUCCEEDED" and finished[0].model_info["tracks"] == 3
    analysis = _rows(
        conn, "SELECT id, organization_id, stage, state FROM processing_jobs WHERE id <> :j", j=job
    )
    assert [(a.organization_id, a.stage, a.state) for a in analysis] == [(ORG, "ANALYZE", "QUEUED")]
    assert sent == [analysis[0].id]
    status = _rows(conn, "SELECT status FROM recordings WHERE id = :r", r=recording)
    assert status[0].status == "ANALYZING"  # no Diarizing, no speaker mapping


def test_a_meeting_without_finished_tracks_fails_clearly(conn):
    _meeting, recording, job = _live_job(conn, [(SARA, "lost.ogg", 0, False)])

    assert _run(conn, job, TrackTranscriber({}), []) == "failed"

    rec = _rows(conn, "SELECT status, error_message FROM recordings WHERE id = :r", r=recording)
    assert tuple(rec[0]) == ("FAILED", "No audio of this meeting is available to process.")


def test_silent_tracks_fail_with_no_speech(conn):
    _meeting, recording, job = _live_job(conn, [(SARA, "quiet.ogg", 0, True)])

    assert _run(conn, job, TrackTranscriber({}), []) == "failed"

    rec = _rows(conn, "SELECT error_message FROM recordings WHERE id = :r", r=recording)
    assert rec[0].error_message == "No speech was found in this meeting."


def test_when_the_queue_is_down_the_analysis_can_be_retried(conn):
    _meeting, recording, job = _live_job(conn, [(SARA, "sara.ogg", 0, True)])
    transcriber = TrackTranscriber({"sara.ogg": [TextSegment(0, 1, "Hello.", 0.9)]})

    def down(_job_id):
        raise ConnectionError("Redis is down")

    run_processing_job(
        _SavepointEngine(conn),
        str(job),
        models=type("Models", (), {"transcriber": transcriber})(),
        recordings_dir="/rec",
        send_job=down,
    )

    rec = _rows(
        conn,
        "SELECT status, failed_stage, error_message FROM recordings WHERE id = :r",
        r=recording,
    )
    assert tuple(rec[0]) == (
        "FAILED",
        "analyze",
        "Processing could not be started. Try again in a few minutes.",
    )
    count = _rows(conn, "SELECT count(*) AS n FROM transcript_segments")
    assert count[0].n == 1  # the transcript is kept; retry (EP-21) runs the analysis
