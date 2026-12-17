"""Retention of recording files (BR-16, FR-MM-14).

Which recordings expire (only Ready ones, after the organization's period), what is
changed in the database (paths cleared, deletion time, audit event) and which files
are removed (only inside the recordings folder).
"""

import uuid

from sqlalchemy import text

from worker.retention import expire_recordings, remove_files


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


def test_an_expired_recording_loses_its_files_and_keeps_a_record(conn):
    org = _org(conn, 30)
    rec = _recording(conn, org, path="up-1/audio.mp3", tracks=["live-1/a.ogg", "live-1/b.ogg"])

    paths = expire_recordings(conn)

    assert sorted(paths) == ["live-1/a.ogg", "live-1/b.ogg", "up-1/audio.mp3"]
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
    assert expire_recordings(conn) == []  # already deleted: nothing more to do


def test_only_ready_recordings_past_their_period_expire(conn):
    org = _org(conn, 30)
    young = _recording(conn, org, processed_days_ago=5)
    failed = _recording(conn, org, status="FAILED", processed_days_ago=None)
    waiting = _recording(conn, org, status="AWAITING_SPEAKER_MAPPING", processed_days_ago=None)
    expired = _recording(conn, org, processed_days_ago=31)

    paths = expire_recordings(conn)

    assert paths == [f"{expired}/audio.mp3"]
    for kept in (young, failed, waiting):
        assert _state(conn, kept).file_deleted_at is None


def test_zero_days_deletes_right_after_processing_and_each_org_has_its_own_period(conn):
    now_org = _org(conn, 0)
    long_org = _org(conn, 365)
    at_once = _recording(conn, now_org, processed_days_ago=0)
    kept = _recording(conn, long_org, processed_days_ago=100)

    assert expire_recordings(conn) == [f"{at_once}/audio.mp3"]
    assert _state(conn, kept).file_deleted_at is None


def test_files_are_removed_only_inside_the_recordings_folder(tmp_path):
    root = tmp_path / "recordings"
    (root / "up-1").mkdir(parents=True)
    (root / "up-1" / "audio.mp3").write_bytes(b"x")
    (root / "up-2").mkdir()
    outside = tmp_path / "keep"
    outside.mkdir()

    remove_files(root, ["up-1/audio.mp3", "../keep/file", "", "missing/audio.mp3"])

    assert not (root / "up-1").exists()
    assert (root / "up-2").exists()  # another recording
    assert outside.exists()
