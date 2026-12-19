"""Retention of recording files (BR-16, FR-MM-14).

Which recordings expire (only Ready ones, after the organization's period), what is
changed in the database (paths cleared, deletion time, audit event), which files are
removed (only inside the recordings folder), and that a recording whose files cannot
be removed is not shown as deleted.
"""

import uuid

from sqlalchemy import text

from worker import retention
from worker.retention import delete_expired_recordings, remove_files


def _org(conn, days):
    org = uuid.uuid4()
    conn.execute(
        text("INSERT INTO organizations (id, retention_days) VALUES (:id, :days)"),
        {"id": org, "days": days},
    )
    return org


def _recording(conn, org, *, processed_days_ago=40, status="READY", path=None, tracks=()):
    meeting, recording = uuid.uuid4(), uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO meetings (id, organization_id, title, language) "
            "VALUES (:m, :o, 'Q4', 'en')"
        ),
        {"m": meeting, "o": org},
    )
    conn.execute(
        text(
            "INSERT INTO recordings (id, organization_id, meeting_id, source, file_path, "
            "status, processed_at) VALUES (:r, :o, :m, 'UPLOAD', :path, :status, "
            "CASE WHEN CAST(:ago AS int) IS NULL THEN NULL "
            "ELSE now() - make_interval(days => CAST(:ago AS int)) END)"
        ),
        {
            "r": recording,
            "o": org,
            "m": meeting,
            "path": path if path is not None else f"{recording}/audio.mp3",
            "status": status,
            "ago": processed_days_ago,
        },
    )
    for track_path in tracks:
        conn.execute(
            text(
                "INSERT INTO recording_tracks (id, organization_id, recording_id, file_path) "
                "VALUES (:id, :o, :r, :path)"
            ),
            {"id": uuid.uuid4(), "o": org, "r": recording, "path": track_path},
        )
    return recording


def _state(conn, recording):
    return conn.execute(
        text("SELECT file_path, file_deleted_at FROM recordings WHERE id = :r"), {"r": recording}
    ).one()


def _files(root, *paths):
    for relative in paths:
        (root / relative).parent.mkdir(parents=True, exist_ok=True)
        (root / relative).write_bytes(b"audio")


def test_an_expired_recording_loses_its_files_and_keeps_a_record(conn, tmp_path):
    org = _org(conn, 30)
    rec = _recording(conn, org, path="up-1/audio.mp3", tracks=["live-1/a.ogg", "live-1/b.ogg"])
    _files(tmp_path, "up-1/audio.mp3", "live-1/a.ogg", "live-1/b.ogg", "other/audio.mp3")

    assert delete_expired_recordings(conn, tmp_path) == 1

    assert not (tmp_path / "up-1").exists() and not (tmp_path / "live-1").exists()
    assert (tmp_path / "other").exists()  # another recording
    path, deleted_at = _state(conn, rec)
    assert path is None and deleted_at is not None
    tracks = conn.execute(text("SELECT file_path FROM recording_tracks")).scalars().all()
    assert tracks == [None, None]
    event = conn.execute(text("SELECT * FROM audit_events")).one()
    assert (event.organization_id, event.actor_id, event.action, event.object_label) == (
        org,
        None,
        "recording_file_deleted",
        "Q4",
    )
    assert event.details == {"reason": "retention", "retentionDays": 30}
    assert delete_expired_recordings(conn, tmp_path) == 0  # already deleted


def test_only_ready_recordings_past_their_period_expire(conn, tmp_path):
    org = _org(conn, 30)
    young = _recording(conn, org, processed_days_ago=5)
    failed = _recording(conn, org, status="FAILED", processed_days_ago=None)
    waiting = _recording(conn, org, status="AWAITING_SPEAKER_MAPPING", processed_days_ago=None)
    expired = _recording(conn, org, processed_days_ago=31)

    assert delete_expired_recordings(conn, tmp_path) == 1

    assert _state(conn, expired).file_deleted_at is not None
    for kept in (young, failed, waiting):
        assert _state(conn, kept).file_deleted_at is None


def test_zero_days_deletes_right_after_processing_and_each_org_has_its_own_period(conn, tmp_path):
    now_org = _org(conn, 0)
    long_org = _org(conn, 365)
    at_once = _recording(conn, now_org, processed_days_ago=0)
    kept = _recording(conn, long_org, processed_days_ago=100)

    assert delete_expired_recordings(conn, tmp_path) == 1
    assert _state(conn, at_once).file_deleted_at is not None
    assert _state(conn, kept).file_deleted_at is None


def test_a_recording_whose_files_cannot_be_removed_is_not_marked_deleted(
    conn, tmp_path, monkeypatch
):
    org = _org(conn, 30)
    stuck = _recording(conn, org, path="stuck/audio.mp3")
    _files(tmp_path, "stuck/audio.mp3")

    def refuse(_folder):
        raise PermissionError("Permission denied")

    monkeypatch.setattr(retention.shutil, "rmtree", refuse)

    assert delete_expired_recordings(conn, tmp_path) == 0

    assert tuple(_state(conn, stuck)) == ("stuck/audio.mp3", None)  # tried again next hour
    assert (tmp_path / "stuck" / "audio.mp3").exists()
    assert conn.execute(text("SELECT count(*) FROM audit_events")).scalar() == 0


def test_files_are_removed_only_inside_the_recordings_folder(tmp_path):
    root = tmp_path / "recordings"
    _files(root, "up-1/audio.mp3")
    (root / "up-2").mkdir()
    outside = tmp_path / "keep"
    outside.mkdir()

    assert remove_files(root, ["up-1/audio.mp3", "missing/audio.mp3"])  # missing: gone
    assert not remove_files(root, ["../keep/file"])
    assert not remove_files(root, [""])  # the folder itself is never removed

    assert not (root / "up-1").exists()
    assert (root / "up-2").exists()  # another recording
    assert outside.exists()
