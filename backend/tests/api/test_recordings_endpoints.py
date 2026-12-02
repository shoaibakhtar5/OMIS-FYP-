"""Upload, status, retry, file deletion and playback: EP-17 to EP-23.

FR-MM-07 to 09, 11, 13, 14; BR-05; NFR-REL-02; NFR-SEC-08; NFR-SEC-05.
Small chunk and size limits are set so the whole flow runs with a few bytes.
"""

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select

from app.core.enums import JobStage, JobState, MeetingStatus, ProcessingStatus, UserRole
from app.core.job_queue import FakeJobQueue, get_job_queue
from app.core.media import DurationReader, get_duration_reader
from app.core.security import create_access_token, create_playback_token
from app.main import app
from app.models.meeting import Meeting, ProcessingJob, Recording
from app.models.workflow import AuditEvent
from tests.api.test_meetings_endpoints import _add_meeting
from tests.conftest import _create_org_and_admin, _create_user

DATA = b"0123456789"  # 10 bytes -> 3 chunks of at most 4 bytes


class FakeDurations(DurationReader):
    def __init__(self) -> None:
        self.value: float | None = 60.0

    def seconds(self, path: Path) -> float | None:
        return self.value


class BrokenQueue(FakeJobQueue):
    def enqueue_processing_job(self, job_id: uuid.UUID) -> None:
        raise ConnectionError("Redis is down")


@pytest.fixture()
def settings(settings, tmp_path):
    """The shared test settings with tiny limits and a temporary recordings folder."""
    return settings.model_copy(
        update={
            "recordings_dir": str(tmp_path / "recordings"),
            "upload_chunk_bytes": 4,
            "max_upload_bytes": 20,
            "max_recording_seconds": 100,
        }
    )


@pytest.fixture()
def queue(client):
    fake = FakeJobQueue()
    app.dependency_overrides[get_job_queue] = lambda: fake
    return fake


@pytest.fixture()
def durations(client):
    fake = FakeDurations()
    app.dependency_overrides[get_duration_reader] = lambda: fake
    return fake


@pytest.fixture()
def org(db, settings):
    organization, admin, admin_token, _ = _create_org_and_admin(db, settings)
    people = {"SUPER_ADMIN": (admin, admin_token)}
    for role in (UserRole.CEO, UserRole.PROJECT_MANAGER, UserRole.EMPLOYEE):
        people[role.value] = _create_user(db, settings, organization.id, role)
    people["EMPLOYEE_2"] = _create_user(db, settings, organization.id, UserRole.EMPLOYEE)
    return organization, people


@pytest.fixture()
def meeting(db, org):
    organization, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    return _add_meeting(db, organization.id, pm.id, [employee.id])


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _session(client, token, meeting_id, **overrides):
    body = {"fileName": "standup.mp3", "sizeBytes": len(DATA), "format": "mp3"}
    body["consentConfirmed"] = True
    body.update(overrides)
    return client.post(f"/api/v1/meetings/{meeting_id}/recordings", json=body, headers=_auth(token))


def _send_chunks(client, token, recording_id, data=DATA, size=4):
    for n in range(0, len(data), size):
        resp = client.put(
            f"/api/v1/recordings/{recording_id}/chunks/{n // size}",
            content=data[n : n + size],
            headers={**_auth(token), "Content-Type": "application/octet-stream"},
        )
        assert resp.status_code == 204, resp.text


def _upload(client, token, meeting_id) -> str:
    """Create a session, send every chunk and complete; return the recording id."""
    recording_id = _session(client, token, meeting_id).json()["recordingId"]
    _send_chunks(client, token, recording_id)
    resp = client.post(f"/api/v1/recordings/{recording_id}/complete", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    return recording_id


def _set_status(db, recording_id, status, failed_stage=None):
    rec = db.get(Recording, uuid.UUID(recording_id))
    rec.status = status
    rec.failed_stage = failed_stage
    db.flush()


# ---------------------------------------------------------------------------
# The whole upload (EP-17, EP-18, EP-19)
# ---------------------------------------------------------------------------


def test_upload_flow_queues_a_job_and_ends_the_meeting(
    client, db, settings, org, meeting, queue, durations
):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]

    resp = _session(client, token, meeting.id)
    assert resp.status_code == 201, resp.text
    session = resp.json()
    assert (session["chunkSizeBytes"], session["totalChunks"]) == (4, 3)
    recording_id = session["recordingId"]

    # While the upload runs the meeting has no recording yet.
    assert (
        client.get(f"/api/v1/meetings/{meeting.id}", headers=_auth(token)).json()["recording"]
        is None
    )

    _send_chunks(client, token, recording_id)
    # Sending a chunk again is safe (the frontend's Retry resumes).
    resp = client.put(
        f"/api/v1/recordings/{recording_id}/chunks/1",
        content=DATA[4:8],
        headers=_auth(token),
    )
    assert resp.status_code == 204

    resp = client.post(f"/api/v1/recordings/{recording_id}/complete", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    status = resp.json()
    assert (status["status"], status["source"], status["failedStage"]) == (
        "QUEUED",
        "UPLOAD",
        None,
    )
    job = db.scalars(
        select(ProcessingJob).where(ProcessingJob.recording_id == uuid.UUID(recording_id))
    ).one()
    assert (job.stage, job.state) == (JobStage.TRANSCRIBE_DIARIZE, JobState.QUEUED)
    assert queue.enqueued == [job.id]

    rec = db.get(Recording, uuid.UUID(recording_id))
    stored = Path(settings.recordings_dir) / rec.file_path
    assert stored.read_bytes() == DATA
    assert sorted(p.name for p in stored.parent.iterdir()) == ["audio.mp3"]  # chunks removed
    assert (rec.duration_seconds, rec.incomplete) == (60, False)

    db.expire_all()
    m = db.get(Meeting, meeting.id)
    assert m.status == MeetingStatus.ENDED  # held elsewhere, now over
    assert m.consent_confirmed_by == pm.id  # BR-05: the confirmation is kept
    view = client.get(f"/api/v1/meetings/{meeting.id}", headers=_auth(token)).json()
    assert view["recording"]["status"] == "QUEUED"
    assert db.scalars(select(AuditEvent).where(AuditEvent.action == "recording_uploaded")).one()


def test_session_rules(client, db, org, meeting, queue, durations):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]

    cases = [
        ({"consentConfirmed": False}, 400, "CONSENT_REQUIRED"),
        ({"format": "flac"}, 400, "UNSUPPORTED_FORMAT"),
        ({"sizeBytes": 21}, 413, "FILE_TOO_LARGE"),
    ]
    for overrides, status_code, code in cases:
        resp = _session(client, token, meeting.id, **overrides)
        assert (resp.status_code, resp.json()["code"]) == (status_code, code), overrides

    for status in (MeetingStatus.IN_PROGRESS, MeetingStatus.CANCELLED):
        other = _add_meeting(db, _org.id, pm.id, [employee.id], status=status)
        assert _session(client, token, other.id).json()["code"] == "INVALID_STATE"

    _upload(client, token, meeting.id)
    resp = _session(client, token, meeting.id)
    assert (resp.status_code, resp.json()["code"]) == (409, "HAS_RECORDING")


def test_an_abandoned_upload_can_be_started_again(client, db, settings, org, meeting):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    first = _session(client, token, meeting.id).json()["recordingId"]
    folder = Path(settings.recordings_dir) / db.get(Recording, uuid.UUID(first)).file_path

    second = _session(client, token, meeting.id)

    assert second.status_code == 201
    assert second.json()["recordingId"] != first
    assert not folder.exists()
    db.expire_all()
    assert db.get(Recording, uuid.UUID(first)) is None


def test_only_the_organizer_uploads(client, org, meeting):
    _org, people = org
    _, ceo_token = people["CEO"]
    _, emp_token = people["EMPLOYEE"]
    assert _session(client, ceo_token, meeting.id).json()["code"] == "ORGANIZER_ONLY"
    assert _session(client, emp_token, meeting.id).status_code == 403


def test_chunk_and_complete_checks(client, db, org, meeting, queue, durations):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    recording_id = _session(client, token, meeting.id).json()["recordingId"]
    url = f"/api/v1/recordings/{recording_id}"

    resp = client.put(f"{url}/chunks/3", content=b"x", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_CHUNK")
    resp = client.put(f"{url}/chunks/0", content=b"12345", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (413, "FILE_TOO_LARGE")

    client.put(f"{url}/chunks/0", content=DATA[:4], headers=_auth(token))
    client.put(f"{url}/chunks/2", content=DATA[8:], headers=_auth(token))
    resp = client.post(f"{url}/complete", headers=_auth(token))
    assert resp.status_code == 400
    assert resp.json()["code"] == "INCOMPLETE_UPLOAD"
    assert resp.json()["details"]["missingChunks"] == [1]
    assert queue.enqueued == []


@pytest.mark.parametrize("seconds, code", [(None, "UNSUPPORTED_FORMAT"), (101.0, "TOO_LONG")])
def test_an_invalid_file_does_not_become_a_recording(
    client, db, settings, org, meeting, queue, durations, seconds, code
):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    durations.value = seconds
    recording_id = _session(client, token, meeting.id).json()["recordingId"]
    folder = Path(settings.recordings_dir) / db.get(Recording, uuid.UUID(recording_id)).file_path
    _send_chunks(client, token, recording_id)

    resp = client.post(f"/api/v1/recordings/{recording_id}/complete", headers=_auth(token))

    assert (resp.status_code, resp.json()["code"]) == (400, code)
    db.expire_all()
    assert db.get(Recording, uuid.UUID(recording_id)) is None  # FR-MM-08
    assert not folder.exists()
    assert db.get(Meeting, meeting.id).status == MeetingStatus.SCHEDULED
    assert queue.enqueued == []


# ---------------------------------------------------------------------------
# Queue failure and retry (EP-21, FR-MM-13, NFR-REL-02)
# ---------------------------------------------------------------------------


def test_queue_down_fails_at_stage_queue_and_retry_makes_a_new_job(
    client, db, org, meeting, durations
):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    app.dependency_overrides[get_job_queue] = lambda: BrokenQueue()

    recording_id = _upload(client, token, meeting.id)
    status = client.get(f"/api/v1/recordings/{recording_id}/status", headers=_auth(token)).json()
    assert (status["status"], status["failedStage"]) == ("FAILED", "queue")
    assert status["errorMessage"]

    working = FakeJobQueue()
    app.dependency_overrides[get_job_queue] = lambda: working
    resp = client.post(f"/api/v1/recordings/{recording_id}/retry", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert (resp.json()["status"], resp.json()["failedStage"]) == ("QUEUED", None)
    jobs = db.scalars(
        select(ProcessingJob)
        .where(ProcessingJob.recording_id == uuid.UUID(recording_id))
        .order_by(ProcessingJob.created_at)
    ).all()
    assert [j.state for j in jobs] == [JobState.FAILED, JobState.QUEUED]  # one row per attempt
    assert working.enqueued == [jobs[1].id]


def test_retry_rules(client, db, org, meeting, queue, durations):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    _, ceo_token = people["CEO"]
    recording_id = _upload(client, token, meeting.id)
    url = f"/api/v1/recordings/{recording_id}/retry"

    resp = client.post(url, headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")  # not failed

    _set_status(db, recording_id, ProcessingStatus.FAILED, "analyze")
    assert client.post(url, headers=_auth(ceo_token)).json()["code"] == "ORGANIZER_ONLY"
    assert client.post(url, headers=_auth(token)).status_code == 200
    newest = db.scalars(
        select(ProcessingJob)
        .where(ProcessingJob.recording_id == uuid.UUID(recording_id))
        .order_by(ProcessingJob.created_at.desc())
    ).first()
    assert newest.stage == JobStage.ANALYZE  # failed at analysis: retry the analysis


# ---------------------------------------------------------------------------
# Status (EP-20): viewers of the meeting only
# ---------------------------------------------------------------------------


def test_status_access(client, db, settings, org, meeting, queue, durations):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    recording_id = _upload(client, token, meeting.id)
    url = f"/api/v1/recordings/{recording_id}/status"

    for viewer in ("PROJECT_MANAGER", "EMPLOYEE", "CEO"):
        resp = client.get(url, headers=_auth(people[viewer][1]))
        assert resp.status_code == 200, viewer
        assert resp.json()["meetingId"] == str(meeting.id)
    assert client.get(url, headers=_auth(people["EMPLOYEE_2"][1])).json()["code"] == "NO_ACCESS"
    assert client.get(url, headers=_auth(people["SUPER_ADMIN"][1])).status_code == 403
    other_org, _, _, _ = _create_org_and_admin(db, settings)
    _, outsider = _create_user(db, settings, other_org.id, UserRole.CEO)
    assert client.get(url, headers=_auth(outsider)).status_code == 404


# ---------------------------------------------------------------------------
# Delete file (EP-22) and playback (EP-23)
# ---------------------------------------------------------------------------


def test_file_cannot_be_deleted_while_processing(client, db, org, meeting, queue, durations):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    recording_id = _upload(client, token, meeting.id)  # QUEUED
    resp = client.delete(f"/api/v1/recordings/{recording_id}/file", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")


def test_delete_file_keeps_the_record_and_stops_playback(
    client, db, settings, org, meeting, queue, durations
):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    recording_id = _upload(client, token, meeting.id)
    rec = db.get(Recording, uuid.UUID(recording_id))
    stored = Path(settings.recordings_dir) / rec.file_path
    _set_status(db, recording_id, ProcessingStatus.READY)

    resp = client.delete(f"/api/v1/recordings/{recording_id}/file", headers=_auth(token))

    assert resp.status_code == 204, resp.text
    assert not stored.exists()
    db.expire_all()
    rec = db.get(Recording, uuid.UUID(recording_id))
    assert (rec.file_path, rec.file_deleted_at is not None) == (None, True)
    assert db.scalars(select(AuditEvent).where(AuditEvent.action == "recording_file_deleted")).one()
    resp = client.get(f"/api/v1/recordings/{recording_id}/playback-url", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (410, "FILE_DELETED")
    _set_status(db, recording_id, ProcessingStatus.FAILED, "transcribe")
    resp = client.post(f"/api/v1/recordings/{recording_id}/retry", headers=_auth(token))
    assert resp.json()["code"] == "INVALID_STATE"  # nothing left to process


def test_playback_link_streams_the_audio_and_supports_seeking(
    client, db, settings, org, meeting, queue, durations
):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    _, emp_token = people["EMPLOYEE"]
    recording_id = _upload(client, token, meeting.id)

    resp = client.get(f"/api/v1/recordings/{recording_id}/playback-url", headers=_auth(emp_token))
    assert resp.status_code == 200, resp.text
    link = resp.json()
    expires = datetime.fromisoformat(link["expiresAt"])
    assert timedelta(minutes=9) < expires - datetime.now(UTC) <= timedelta(minutes=10)

    audio = client.get(link["url"])  # no Authorization header: the token is the key
    assert audio.status_code == 200
    assert audio.content == DATA
    assert audio.headers["content-type"] == "audio/mpeg"
    part = client.get(link["url"], headers={"Range": "bytes=2-5"})
    assert (part.status_code, part.content) == (206, DATA[2:6])


def test_playback_link_cannot_be_forged_reused_or_expired(
    client, db, settings, org, meeting, queue, durations
):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    recording_id = _upload(client, token, meeting.id)
    audio = f"/api/v1/recordings/{recording_id}/audio"
    rec = db.get(Recording, uuid.UUID(recording_id))

    expired, _ = create_playback_token(
        recording_id=rec.id,
        organization_id=rec.organization_id,
        settings=settings,
        now=datetime.now(UTC) - timedelta(minutes=11),
    )
    other_recording, _ = create_playback_token(
        recording_id=uuid.uuid4(), organization_id=rec.organization_id, settings=settings
    )
    access_token = create_access_token(
        user_id=pm.id,
        organization_id=rec.organization_id,
        role=pm.role,
        session_id=uuid.uuid4(),
        settings=settings,
    )
    for bad in (expired, other_recording, access_token, "not-a-token"):
        resp = client.get(audio, params={"token": bad})
        assert (resp.status_code, resp.json()["code"]) == (403, "LINK_INVALID")
