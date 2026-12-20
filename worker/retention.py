"""Retention: delete recording files when the organization's period has passed (BR-16).

FR (SRS 4.3): the recording files of a meeting (the uploaded file, or all participant
track files of a live meeting) are deleted when the organization's retention period
after successful processing has passed. retention_days is 0 to 365; 0 means delete
right after successful processing. "Successful processing" is recordings.processed_at,
set when the recording first becomes Ready.

Only the audio goes: the transcript, analysis and tasks stay, as when the organizer
deletes the file (FR-MM-14, BR-10). A recording that is not Ready (still processing,
waiting for speaker mapping, or failed) keeps its file (NFR-REL: a failure never
removes the original).

Runs every hour from Celery beat (see celery_app.py). For each expired recording the
files are removed first; only when all of them are gone is the recording marked as
deleted. A file that cannot be removed (for example a permission problem) is logged
and the recording stays as it is, to be tried again next hour; it is never shown as
deleted while its audio is still on disk. A file that is already missing counts as
gone, so a run that removed the files but failed to save is completed by the next one.
"""

import json
import logging
import shutil
from pathlib import Path

from sqlalchemy import Connection, text

logger = logging.getLogger("omis.worker")


def _expired(conn: Connection):
    """Ready recordings past their organization's retention period, locked."""
    return conn.execute(
        text(
            "SELECT r.id, r.organization_id, r.meeting_id, r.file_path, o.retention_days, "
            "m.title FROM recordings r "
            "JOIN organizations o ON o.id = r.organization_id "
            "JOIN meetings m ON m.id = r.meeting_id AND m.organization_id = r.organization_id "
            "WHERE r.status = 'READY' AND r.file_deleted_at IS NULL "
            "AND r.processed_at IS NOT NULL "
            "AND r.processed_at + make_interval(days => o.retention_days) <= now() "
            "FOR UPDATE OF r SKIP LOCKED"
        )
    ).all()


def _track_paths(conn: Connection, rec) -> list[str]:
    return list(
        conn.execute(
            text(
                "SELECT file_path FROM recording_tracks "
                "WHERE recording_id = :id AND organization_id = :org AND file_path IS NOT NULL"
            ),
            {"id": rec.id, "org": rec.organization_id},
        ).scalars()
    )


def _mark_deleted(conn: Connection, rec) -> None:
    conn.execute(
        text(
            "UPDATE recording_tracks SET file_path = NULL "
            "WHERE recording_id = :id AND organization_id = :org"
        ),
        {"id": rec.id, "org": rec.organization_id},
    )
    conn.execute(
        text("UPDATE recordings SET file_path = NULL, file_deleted_at = now() WHERE id = :id"),
        {"id": rec.id},
    )
    # Same audit action as a deletion by the organizer, with no actor: the system did it.
    conn.execute(
        text(
            "INSERT INTO audit_events (organization_id, actor_id, action, object_type, "
            "object_id, object_label, details, created_at) VALUES (:org, NULL, "
            "'recording_file_deleted', 'meeting', :meeting, :title, "
            "CAST(:details AS jsonb), now())"
        ),
        {
            "org": rec.organization_id,
            "meeting": str(rec.meeting_id),
            "title": rec.title[:300],
            "details": json.dumps({"reason": "retention", "retentionDays": rec.retention_days}),
        },
    )


def delete_expired_recordings(conn: Connection, recordings_dir: str | Path) -> int:
    """Delete the files of every expired recording; return how many were deleted."""
    deleted = 0
    for rec in _expired(conn):
        paths = [p for p in [rec.file_path, *_track_paths(conn, rec)] if p]
        if remove_files(recordings_dir, paths):
            _mark_deleted(conn, rec)
            deleted += 1
        else:
            logger.error(
                "Retention could not delete the files of recording %s; trying again next hour",
                rec.id,
            )
    return deleted


def remove_files(recordings_dir: str | Path, paths: list[str]) -> bool:
    """Remove each file's top folder under recordings_dir, like the backend's
    storage.delete. True when every folder is gone (also if it was already missing);
    False when one could not be removed or lies outside the folder."""
    root = Path(recordings_dir).resolve()
    all_gone = True
    for relative in paths:
        folder = (root / relative.split("/")[0]).resolve()
        if folder == root or root not in folder.parents:
            logger.warning("Retention skipped a path outside the recordings folder")
            all_gone = False
            continue
        try:
            shutil.rmtree(folder)
        except FileNotFoundError:
            pass  # already gone
        except OSError:
            logger.exception("Retention could not remove a recording folder")
            all_gone = False
    return all_gone
