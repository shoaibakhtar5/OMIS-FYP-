"""Live meetings: EP-38 to EP-42 (UC-09, UC-23, UC-24; FR-MM-04 to 06, 09, 10, 16 to 24).

LiveKit is replaced by FakeLiveKit: join tokens and webhook signatures are real,
server calls are only recorded. Covers who may start, join and end, the notice, the
time and state rules, the 10-person limit, listeners, the webhooks (join and leave
times, one recorded file per microphone track, finished files, the room closing by
itself) and that processing starts once every track file is finished.
"""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import jwt
import pytest
from sqlalchemy import select

from app.core.enums import JobStage, MeetingStatus, ProcessingStatus, UserRole
from app.core.job_queue import FakeJobQueue, get_job_queue
from app.core.livekit import FakeLiveKit, RoomMember, get_livekit
from app.main import app
from app.models.meeting import (
    MeetingHistory,
    MeetingParticipant,
    ProcessingJob,
    Recording,
    RecordingTrack,
)
from tests.api import test_meetings_endpoints as meetings
from tests.conftest import _create_user

org = meetings.org  # one organization with a user of every role
_add_meeting = meetings._add_meeting
_auth = meetings._auth

NOTICE = {"noticeAcknowledged": True}
EGRESS_DIR = "/data/recordings"


@pytest.fixture()
def settings(settings, tmp_path):
    return settings.model_copy(
        update={"recordings_dir": str(tmp_path / "recordings"), "livekit_url": "wss://rtc.test"}
    )


@pytest.fixture()
def livekit(client, settings):
    fake = FakeLiveKit(settings)
    app.dependency_overrides[get_livekit] = lambda: fake
    return fake


@pytest.fixture()
def queue(client):
    fake = FakeJobQueue()
    app.dependency_overrides[get_job_queue] = lambda: fake
    return fake


@pytest.fixture()
def meeting(db, org):
    """A meeting of the PM with the EMPLOYEE invited, scheduled a minute ago."""
    organization, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    start = datetime.now(UTC) - timedelta(minutes=1)
    return _add_meeting(db, organization.id, pm.id, [employee.id], start=start)


@pytest.fixture()
def live(client, org, livekit, meeting):
    """The meeting, started by its organizer."""
    assert _start(client, org[1], meeting).status_code == 200
    livekit.calls.clear()
    return meeting


def _start(client, people, meeting, role="PROJECT_MANAGER", body=NOTICE):
    token = people[role][1]
    return client.post(f"/api/v1/meetings/{meeting.id}/start", json=body, headers=_auth(token))


def _join(client, people, meeting, role="EMPLOYEE", body=NOTICE):
    url = f"/api/v1/meetings/{meeting.id}/join-token"
    return client.post(url, json=body, headers=_auth(people[role][1]))


def _end(client, people, meeting, role="PROJECT_MANAGER"):
    url = f"/api/v1/meetings/{meeting.id}/end"
    return client.post(url, headers=_auth(people[role][1]))


def _webhook(client, livekit, event: dict, *, signature=None):
    body = json.dumps(event).encode()
    header = signature if signature is not None else livekit.sign_webhook(body)
    return client.post(
        "/api/v1/rtc/events",
        content=body,
        headers={"Authorization": header, "Content-Type": "application/webhook+json"},
    )


def _event(kind, meeting, **extra):
    return {"event": kind, "room": {"name": str(meeting.id)}, **extra}


def _joined(client, livekit, meeting, user):
    event = _event("participant_joined", meeting, participant={"identity": str(user.id)})
    assert _webhook(client, livekit, event).status_code == 204


def _microphone(client, livekit, meeting, user, track="TR_1"):
    event = _event(
        "track_published",
        meeting,
        participant={"identity": str(user.id)},
        # As LiveKit sends it: no "type", because AUDIO is the default (protobuf JSON).
        track={"sid": track, "source": "MICROPHONE"},
    )
    assert _webhook(client, livekit, event).status_code == 204


def _file_done(client, livekit, meeting, path, status="EGRESS_COMPLETE", seconds=60):
    started = int((datetime.now(UTC)).timestamp() * 1e9)
    event = {
        "event": "egress_ended",
        "egressInfo": {
            "roomName": str(meeting.id),
            "status": status,
            "fileResults": [
                {"filename": path, "duration": str(seconds * 10**9), "startedAt": str(started)}
            ],
        },
    }
    assert _webhook(client, livekit, event).status_code == 204


def _recording(db, meeting):
    db.expire_all()
    return db.scalar(select(Recording).where(Recording.meeting_id == meeting.id))


def _tracks(db, meeting):
    rec = _recording(db, meeting)
    return db.scalars(select(RecordingTrack).where(RecordingTrack.recording_id == rec.id)).all()


def _participant(db, meeting, user):
    db.expire_all()
    return db.get(MeetingParticipant, (meeting.id, user.id))


def _claims(token, settings):
    return jwt.decode(token, settings.livekit_api_secret, algorithms=["HS256"])


# ---- EP-38 ---------------------------------------------------------------------------


def test_the_organizer_starts_the_meeting_and_gets_a_token(
    client, db, org, settings, livekit, meeting
):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]

    resp = _start(client, people, meeting)

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert (data["serverUrl"], data["listener"]) == ("wss://rtc.test", False)
    claims = _claims(data["token"], settings)
    assert claims["sub"] == str(pm.id) and claims["video"]["room"] == str(meeting.id)
    assert claims["video"]["canPublish"] is True
    assert claims["exp"] - claims["nbf"] == 10 * 60  # FR-MM-04: 10 minutes
    method, body = livekit.calls[0]
    assert (method, body["maxParticipants"], body["departureTimeout"]) == ("CreateRoom", 10, 300)

    db.expire_all()
    assert (meeting.status, meeting.room_id) == (MeetingStatus.IN_PROGRESS, str(meeting.id))
    assert meeting.started_at is not None
    rec = _recording(db, meeting)
    assert (rec.source.value, rec.status) == ("LIVE", ProcessingStatus.RECORDED)
    assert _participant(db, meeting, pm).notice_ack_at is not None  # FR-MM-05
    history = db.scalar(select(MeetingHistory).where(MeetingHistory.meeting_id == meeting.id))
    assert history.changes["status"] == {"from": "SCHEDULED", "to": "IN_PROGRESS"}
    # While it is held, the meeting shows In Progress and no recording (FR-MM-11).
    view = client.get(f"/api/v1/meetings/{meeting.id}", headers=_auth(token)).json()
    assert (view["status"], view["recording"]) == ("IN_PROGRESS", None)


def test_only_the_organizer_starts_and_only_when_allowed(client, db, org, livekit):
    organization, people = org
    pm, _ = people["PROJECT_MANAGER"]
    soon = _add_meeting(
        db, organization.id, pm.id, [], start=datetime.now(UTC) + timedelta(hours=1)
    )
    past = datetime.now(UTC) - timedelta(minutes=1)
    ready = _add_meeting(db, organization.id, pm.id, [], start=past)
    cancelled = _add_meeting(
        db, organization.id, pm.id, [], start=past, status=MeetingStatus.CANCELLED
    )

    def code(resp):
        return resp.status_code, resp.json()["code"]

    assert code(_start(client, people, ready, role="CEO")) == (403, "ORGANIZER_ONLY")
    assert _start(client, people, ready, role="EMPLOYEE").status_code == 403  # not a manager
    assert _start(client, people, ready, role="SUPER_ADMIN").status_code == 403
    body = {"noticeAcknowledged": False}
    assert code(_start(client, people, ready, body=body)) == (400, "NOTICE_REQUIRED")
    assert code(_start(client, people, soon)) == (400, "TOO_EARLY")  # FR-MM-16
    assert code(_start(client, people, cancelled)) == (400, "INVALID_STATE")
    assert livekit.calls == []  # no room was created

    livekit.down = True  # UC-09 4.b
    assert code(_start(client, people, ready)) == (503, "RTC_UNAVAILABLE")
    db.expire_all()
    assert ready.status == MeetingStatus.SCHEDULED and _recording(db, ready) is None


# ---- EP-39 ---------------------------------------------------------------------------


def test_an_invited_participant_gets_a_token_while_the_meeting_is_held(
    client, db, org, settings, livekit, meeting
):
    _org, people = org
    employee, _ = people["EMPLOYEE"]

    def code(resp):
        return resp.status_code, resp.json()["code"]

    assert code(_join(client, people, meeting)) == (409, "NOT_STARTED")
    _start(client, people, meeting)
    assert code(_join(client, people, meeting, role="EMPLOYEE_2")) == (403, "NOT_INVITED")
    assert code(_join(client, people, meeting, role="CEO")) == (403, "NOT_INVITED")
    assert _join(client, people, meeting, role="SUPER_ADMIN").status_code == 403
    body = {"noticeAcknowledged": False}
    assert code(_join(client, people, meeting, body=body)) == (400, "NOTICE_REQUIRED")

    resp = _join(client, people, meeting)

    assert resp.status_code == 200, resp.text
    claims = _claims(resp.json()["token"], settings)
    assert claims["sub"] == str(employee.id) and claims["video"]["room"] == str(meeting.id)
    assert _participant(db, meeting, employee).notice_ack_at is not None  # FR-MM-23


def test_a_listener_may_not_publish(client, org, settings, live):
    _org, people = org

    resp = _join(client, people, live, body={"noticeAcknowledged": True, "listener": True})

    assert resp.json()["listener"] is True
    assert _claims(resp.json()["token"], settings)["video"]["canPublish"] is False


def test_the_eleventh_person_finds_the_meeting_full(client, db, org, settings, livekit, live):
    organization, people = org
    for _ in range(10):  # ten people in the room
        user, _ = _create_user(db, settings, organization.id, UserRole.EMPLOYEE)
        db.add(
            MeetingParticipant(meeting_id=live.id, user_id=user.id, organization_id=organization.id)
        )
        db.flush()
        _joined(client, livekit, live, user)

    resp = _join(client, people, live)

    assert (resp.status_code, resp.json()["code"]) == (409, "MEETING_FULL")


def test_no_token_after_the_end(client, org, livekit, queue, live):
    _org, people = org
    _end(client, people, live)

    resp = _join(client, people, live)

    assert (resp.status_code, resp.json()["code"]) == (409, "MEETING_ENDED")


# ---- EP-42: webhooks -------------------------------------------------------------------


def test_join_and_leave_times_are_kept_and_a_rejoin_is_present_again(
    client, db, org, livekit, live
):
    _org, people = org
    employee, _ = people["EMPLOYEE"]

    _joined(client, livekit, live, employee)
    first = _participant(db, live, employee).first_joined_at
    event = _event("participant_left", live, participant={"identity": str(employee.id)})
    _webhook(client, livekit, event)
    assert _participant(db, live, employee).last_left_at is not None
    _joined(client, livekit, live, employee)  # FR-MM-10

    p = _participant(db, live, employee)
    assert (p.first_joined_at, p.last_left_at) == (first, None)


def test_each_microphone_track_is_recorded_to_its_own_file(client, db, org, livekit, live):
    _org, people = org
    employee, _ = people["EMPLOYEE"]
    rec = _recording(db, live)

    _microphone(client, livekit, live, employee, track="TR_A")
    _microphone(client, livekit, live, employee, track="TR_A")  # sent again: ignored
    _microphone(client, livekit, live, employee, track="TR_B")  # after a rejoin
    not_microphones = (
        {"sid": "TR_V", "type": "VIDEO", "source": "CAMERA"},  # FR-MM-22: never recorded
        {"sid": "TR_S", "source": "SCREEN_SHARE_AUDIO"},  # audio, but not a microphone
    )
    for track in not_microphones:
        event = _event(
            "track_published", live, participant={"identity": str(employee.id)}, track=track
        )
        assert _webhook(client, livekit, event).status_code == 204

    tracks = _tracks(db, live)
    assert sorted(t.file_path for t in tracks) == [
        f"{rec.id.hex}/{employee.id}-TR_A.ogg",
        f"{rec.id.hex}/{employee.id}-TR_B.ogg",
    ]
    assert all(t.user_id == employee.id and t.duration_ms is None for t in tracks)
    assert [(m, b["trackId"], b["file"]["filepath"]) for m, b in livekit.calls] == [
        ("StartTrackEgress", "TR_A", f"{EGRESS_DIR}/{rec.id.hex}/{employee.id}-TR_A.ogg"),
        ("StartTrackEgress", "TR_B", f"{EGRESS_DIR}/{rec.id.hex}/{employee.id}-TR_B.ogg"),
    ]


def test_an_unsigned_or_changed_webhook_is_refused(client, db, org, livekit, live):
    _org, people = org
    employee, _ = people["EMPLOYEE"]
    event = _event("participant_joined", live, participant={"identity": str(employee.id)})

    resp = _webhook(client, livekit, event, signature="")
    assert (resp.status_code, resp.json()["code"]) == (401, "INVALID_SIGNATURE")
    other = livekit.sign_webhook(b'{"event": "room_finished"}')
    assert _webhook(client, livekit, event, signature=other).status_code == 401
    forged = jwt.encode({"iss": "omis-dev", "sha256": "x"}, "not-our-secret-at-all-32-chars!!")
    assert _webhook(client, livekit, event, signature=forged).status_code == 401
    assert _participant(db, live, employee).first_joined_at is None


def test_a_webhook_for_another_room_changes_nothing(client, livekit):
    event = {"event": "room_finished", "room": {"name": "not-ours"}}
    assert _webhook(client, livekit, event).status_code == 204


# ---- EP-40 and processing ----------------------------------------------------------------


def test_ending_closes_the_room_and_processing_waits_for_the_files(
    client, db, org, livekit, queue, live
):
    _org, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    _joined(client, livekit, live, pm)
    _microphone(client, livekit, live, pm, track="TR_P")
    _microphone(client, livekit, live, employee, track="TR_E")
    livekit.calls.clear()
    assert _end(client, people, live, role="CEO").json()["code"] == "ORGANIZER_ONLY"

    resp = _end(client, people, live)

    assert resp.status_code == 200, resp.text
    assert (resp.json()["source"], resp.json()["status"]) == ("LIVE", "RECORDED")
    assert livekit.calls == [("DeleteRoom", {"room": str(live.id)})]
    db.expire_all()
    assert live.status == MeetingStatus.ENDED and live.ended_at is not None
    assert _participant(db, live, pm).last_left_at is not None  # FR-MM-23
    assert queue.enqueued == []  # two files are still being written

    files = {t.user_id: t.file_path for t in _tracks(db, live)}
    pm_file, employee_file = files[pm.id], files[employee.id]
    _file_done(client, livekit, live, f"{EGRESS_DIR}/{pm_file}")
    assert queue.enqueued == []
    _file_done(client, livekit, live, f"{EGRESS_DIR}/{employee_file}", status="EGRESS_FAILED")

    rec = _recording(db, live)
    assert (rec.status, rec.incomplete) == (ProcessingStatus.QUEUED, True)  # UC-24 4.a
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.recording_id == rec.id))
    assert job.stage == JobStage.TRANSCRIBE_DIARIZE and queue.enqueued == [job.id]
    done = {t.file_path: (t.complete, t.duration_ms) for t in _tracks(db, live)}
    assert done == {pm_file: (True, 60_000), employee_file: (False, 60_000)}
    assert _end(client, people, live).json()["code"] == "INVALID_STATE"


def test_a_live_meeting_plays_back_once_the_worker_has_mixed_its_tracks(
    client, db, org, settings, livekit, queue, live
):
    _org, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, employee_token = people["EMPLOYEE"]
    _microphone(client, livekit, live, pm, track="TR_P")
    _microphone(client, livekit, live, employee, track="TR_E")
    _end(client, people, live)
    files = {t.user_id: t.file_path for t in _tracks(db, live)}
    _file_done(client, livekit, live, f"{EGRESS_DIR}/{files[pm.id]}")
    _file_done(client, livekit, live, f"{EGRESS_DIR}/{files[employee.id]}", status="EGRESS_FAILED")
    rec = _recording(db, live)
    url = f"/api/v1/recordings/{rec.id}/playback-url"

    waiting = client.get(url, headers=_auth(employee_token))
    assert (waiting.status_code, waiting.json()["code"]) == (400, "INVALID_STATE")

    # What the worker does (worker/pipeline/live.py): one file next to the tracks.
    mixed = f"{rec.id.hex}/meeting.ogg"
    (Path(settings.recordings_dir) / mixed).parent.mkdir(parents=True, exist_ok=True)
    (Path(settings.recordings_dir) / mixed).write_bytes(b"OggS mixed")
    rec.file_path, rec.format = mixed, "ogg"
    db.flush()

    link = client.get(url, headers=_auth(employee_token))
    assert link.status_code == 200, link.text  # also with a lost track (incomplete)
    audio = client.get(link.json()["url"])
    assert (audio.status_code, audio.content) == (200, b"OggS mixed")
    assert audio.headers["content-type"] == "audio/ogg"


def test_a_meeting_with_no_audio_fails_clearly(client, db, org, livekit, queue, live):
    _org, people = org

    _end(client, people, live)

    rec = _recording(db, live)
    assert (rec.status, rec.error_message) == (
        ProcessingStatus.FAILED,
        "No audio was recorded in this meeting.",
    )
    assert queue.enqueued == []


def test_the_room_closing_by_itself_ends_the_meeting(client, db, org, livekit, queue, live):
    _org, people = org
    employee, _ = people["EMPLOYEE"]
    _microphone(client, livekit, live, employee)
    path = _tracks(db, live)[0].file_path
    _file_done(client, livekit, live, f"{EGRESS_DIR}/{path}")

    _webhook(client, livekit, _event("room_finished", live))  # FR-MM-18, UC-24 1.a

    db.expire_all()
    assert live.status == MeetingStatus.ENDED
    assert _recording(db, live).status == ProcessingStatus.QUEUED
    assert len(queue.enqueued) == 1
    reasons = db.scalars(select(MeetingHistory.changes).where(MeetingHistory.meeting_id == live.id))
    assert any(c.get("reason") == "room empty" for c in reasons)


# ---- EP-41 ---------------------------------------------------------------------------


def test_the_room_shows_who_is_present(client, org, livekit, live):
    _org, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, employee_token = people["EMPLOYEE"]
    now = datetime.now(UTC).replace(microsecond=0)
    livekit.room_members = [
        RoomMember(identity=str(pm.id), muted=False, listener=False, joined_at=now),
        RoomMember(identity=str(employee.id), muted=True, listener=True, joined_at=now),
        RoomMember(identity="EG_recorder", muted=True, listener=True, joined_at=now),
    ]

    resp = client.get(f"/api/v1/meetings/{live.id}/room", headers=_auth(employee_token))

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert (data["status"], data["maxParticipants"]) == ("IN_PROGRESS", 10)
    assert [(p["user"]["name"], p["muted"], p["listener"]) for p in data["participants"]] == [
        (pm.name, False, False),
        (employee.name, True, True),
    ]
    outsider = people["EMPLOYEE_2"][1]
    url = f"/api/v1/meetings/{live.id}/room"
    assert client.get(url, headers=_auth(outsider)).status_code == 403
