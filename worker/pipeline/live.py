"""The transcription stage for a live meeting (FR-SP-16, FR-SP-14, FR-MM-10, FR-MM-21).

Each participant's track was recorded to its own file, with its offset from the
start of the meeting (a rejoin gives the same person another track). So:
1. every finished track is converted and transcribed on its own, in the meeting's
   language;
2. its segments are moved by the track's offset onto the meeting's timeline and
   tagged with the participant who produced the track: the speaker is known, so no
   diarization and no speaker mapping are needed;
3. the segments of all tracks are merged into one transcript in time order; a
   segment is marked as overlapping speech when someone else talks at the same time
   for at least MIN_OVERLAP_SECONDS (FR-SP-14);
4. the tracks are mixed into one file, each at its offset, so the meeting can be
   played back like an upload (EP-23). If mixing fails, the transcript is still
   saved; only playback is not available;
5. the analysis job is queued: status Transcribing -> Analyzing (SRS Figure 3 for
   live meetings: no Diarizing and no Awaiting Speaker Mapping).

As for uploads, everything is saved in one transaction, and an existing transcript
is never replaced (BR-13). Tracks the recorder could not finish (incomplete) are
left out; the others are processed (UC-24 4.a).
"""

import json
import logging
import subprocess
import tempfile
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import Connection, Engine, text

from worker.adapters.remote import RemoteServiceError
from worker.adapters.speech import TextSegment, Transcriber
from worker.jobs import fail_job
from worker.pipeline.audio import mix as ffmpeg_mix
from worker.pipeline.audio import to_wav
from worker.pipeline.merge import MIN_OVERLAP_SECONDS
from worker.pipeline.speech import StageError

SPEECH_SERVICE_DOWN = "The speech service is not available right now. Try again later."
QUEUE_DOWN = "Processing could not be started. Try again in a few minutes."
PLAYBACK_FILE = "meeting.ogg"  # next to the tracks, so deleting the folder removes it

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Track:
    user_id: uuid.UUID
    file_path: str
    offset_ms: int


@dataclass(frozen=True)
class LiveSegment:
    user_id: uuid.UUID
    start: float  # seconds from the start of the meeting
    end: float
    text: str
    confidence: float | None
    language: str
    is_overlap: bool = False


def place(track: Track, segments: list[TextSegment], language: str) -> list[LiveSegment]:
    """Move a track's segments onto the meeting's timeline, tagged with its owner."""
    shift = track.offset_ms / 1000
    return [
        LiveSegment(
            user_id=track.user_id,
            start=s.start + shift,
            end=s.end + shift,
            text=s.text,
            confidence=s.confidence,
            language=language,
        )
        for s in segments
        if s.text.strip()
    ]


def merge(segments: list[LiveSegment]) -> list[LiveSegment]:
    """All tracks in time order; overlapping speech marked (FR-SP-14)."""
    ordered = sorted(segments, key=lambda s: (s.start, s.end, str(s.user_id)))
    merged = []
    for seg in ordered:
        overlap = any(
            other.user_id != seg.user_id
            and min(seg.end, other.end) - max(seg.start, other.start) >= MIN_OVERLAP_SECONDS
            for other in ordered
        )
        merged.append(
            LiveSegment(
                seg.user_id, seg.start, seg.end, seg.text, seg.confidence, seg.language, overlap
            )
        )
    return merged


def _load(conn: Connection, job_id: uuid.UUID):
    rec = conn.execute(
        text(
            "SELECT r.id, r.organization_id, r.meeting_id, m.language "
            "FROM processing_jobs j "
            "JOIN recordings r ON r.id = j.recording_id "
            "JOIN meetings m ON m.id = r.meeting_id AND m.organization_id = r.organization_id "
            "WHERE j.id = :job_id"
        ),
        {"job_id": job_id},
    ).one()
    tracks = [
        Track(row.user_id, row.file_path, row.offset_ms)
        for row in conn.execute(
            text(
                "SELECT user_id, file_path, offset_ms FROM recording_tracks "
                "WHERE recording_id = :r AND organization_id = :org "
                "AND complete AND file_path IS NOT NULL ORDER BY offset_ms, file_path"
            ),
            {"r": rec.id, "org": rec.organization_id},
        )
    ]
    return rec, tracks


def run_live_stage(
    engine: Engine,
    job_id: uuid.UUID,
    *,
    transcriber: Transcriber,
    recordings_dir: str,
    send_job: Callable[[uuid.UUID], None],
    convert: Callable[[Path, Path], None] | None = None,
    mix: Callable[[list[tuple[Path, int]], Path], None] | None = None,
) -> None:
    """Run the stage for a job that start_job has just set RUNNING."""
    convert = convert or to_wav
    mix = mix or ffmpeg_mix
    with engine.begin() as conn:
        rec, tracks = _load(conn, job_id)
    if not tracks:
        raise StageError(
            "No finished track files", "No audio of this meeting is available to process."
        )

    placed: list[LiveSegment] = []
    languages: list[str] = []
    clock = time.monotonic()
    try:
        with tempfile.TemporaryDirectory(prefix="omis-") as tmp:
            for n, track in enumerate(tracks):
                wav = Path(tmp) / f"track-{n}.wav"
                convert(Path(recordings_dir) / track.file_path, wav)
                transcript = transcriber.transcribe(wav, rec.language)
                languages.append(transcript.language)
                placed.extend(place(track, transcript.segments, transcript.language))
    except RemoteServiceError as exc:  # SPEECH_PROVIDER=remote and the server is down
        raise StageError(str(exc), SPEECH_SERVICE_DOWN) from exc
    if not placed:
        raise StageError("No speech found", "No speech was found in this meeting.")
    segments = merge(placed)
    seconds = round(time.monotonic() - clock, 1)
    playback = _mix_for_playback(rec.id, tracks, recordings_dir, mix)

    analysis_job = uuid.uuid4()
    with engine.begin() as conn:
        _save(conn, rec, segments)
        conn.execute(
            text(
                "UPDATE processing_jobs SET state = 'SUCCEEDED', finished_at = now(), "
                "model_info = CAST(:info AS jsonb), timings = CAST(:timings AS jsonb) "
                "WHERE id = :job_id"
            ),
            {
                "info": json.dumps(
                    {
                        "transcriber": transcriber.describe(),
                        "diarizer": None,  # live meetings: one track per person
                        "tracks": len(tracks),
                        "languages": sorted(set(languages)),
                    }
                ),
                "timings": json.dumps({"transcribeSeconds": seconds}),
                "job_id": job_id,
            },
        )
        conn.execute(
            text(
                "INSERT INTO processing_jobs (id, organization_id, recording_id, stage, state, "
                "created_at) VALUES (:id, :org, :r, 'ANALYZE', 'QUEUED', now())"
            ),
            {"id": analysis_job, "org": rec.organization_id, "r": rec.id},
        )
        conn.execute(
            text("UPDATE recordings SET status = 'ANALYZING' WHERE id = :id"), {"id": rec.id}
        )
        if playback:
            conn.execute(
                text("UPDATE recordings SET file_path = :path, format = 'ogg' WHERE id = :id"),
                {"path": playback, "id": rec.id},
            )
    _send(engine, send_job, analysis_job)


def _mix_for_playback(
    recording_id: uuid.UUID,
    tracks: list[Track],
    recordings_dir: str,
    mix: Callable[[list[tuple[Path, int]], Path], None],
) -> str | None:
    """Mix the tracks into PLAYBACK_FILE; return its path under recordings_dir, or
    None when FFmpeg could not make it (playback then stays unavailable)."""
    path = (Path(tracks[0].file_path).parent / PLAYBACK_FILE).as_posix()
    root = Path(recordings_dir)
    try:
        mix([(root / t.file_path, t.offset_ms) for t in tracks], root / path)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as exc:
        logger.warning(
            "Could not mix the tracks of recording %s for playback: %r", recording_id, exc
        )
        return None
    return path


def _send(engine: Engine, send_job: Callable[[uuid.UUID], None], job_id: uuid.UUID) -> None:
    """Queue the analysis after the commit. If the queue cannot be reached, the
    analysis job fails and the organizer can retry it (EP-21), as for uploads."""
    try:
        send_job(job_id)
    except Exception as exc:
        with engine.begin() as conn:
            fail_job(
                conn,
                job_id,
                error=f"Could not reach the job queue: {exc!r}"[:2000],
                user_message=QUEUE_DOWN,
            )


def _save(conn: Connection, rec, segments: list[LiveSegment]) -> None:
    already = conn.execute(
        text("SELECT 1 FROM transcript_segments WHERE meeting_id = :m LIMIT 1"),
        {"m": rec.meeting_id},
    ).first()
    if already:
        return  # BR-13: a transcript is never replaced
    conn.execute(
        text(
            "INSERT INTO transcript_segments (organization_id, meeting_id, seq, speaker_label, "
            "speaker_user_id, start_ms, end_ms, text, language, confidence, is_overlap) "
            "VALUES (:org, :meeting, :seq, NULL, :user_id, :start_ms, :end_ms, :text, "
            ":language, :confidence, :overlap)"
        ),
        [
            {
                "org": rec.organization_id,
                "meeting": rec.meeting_id,
                "seq": seq,
                "user_id": seg.user_id,
                "start_ms": round(seg.start * 1000),
                "end_ms": round(seg.end * 1000),
                "text": seg.text,
                "language": seg.language,
                "confidence": seg.confidence,
                "overlap": seg.is_overlap,
            }
            for seq, seg in enumerate(segments, start=1)
        ],
    )
