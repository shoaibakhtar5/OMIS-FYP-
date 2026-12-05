"""Transcript and speaker mapping: EP-24, EP-25 (UC-11, FR-SP-04 to 07, BR-13).

A recording is uploaded through the API, then the segments the worker would write
are added directly, so no model runs here.
"""

import uuid

import pytest
from sqlalchemy import select

from app.core.enums import JobStage, ProcessingStatus, RecordingSource
from app.core.job_queue import FakeJobQueue, get_job_queue
from app.main import app
from app.models.content import SpeakerMapping, TranscriptSegment
from app.models.meeting import ProcessingJob, Recording
from tests.api import test_recordings_endpoints as recordings
from tests.api.test_recordings_endpoints import BrokenQueue, _auth, _upload
from tests.conftest import _create_org_and_admin

# The upload fixtures of the recordings tests (small limits, temporary folder).
settings = recordings.settings
queue = recordings.queue
durations = recordings.durations
org = recordings.org


@pytest.fixture()
def uploaded(client, db, org, queue, durations):
    """An uploaded meeting (PM organizer, EMPLOYEE participant) waiting for mapping."""
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting_id, recording_id = _upload(client, token, [employee.id])
    rec = db.get(Recording, uuid.UUID(recording_id))
    rec.status = ProcessingStatus.AWAITING_SPEAKER_MAPPING
    texts = [
        ("SPEAKER_00", 0, 4000, "Let's start with the report.", 0.9),
        ("SPEAKER_01", 4000, 6000, "It is almost done.", 0.3),
        ("SPEAKER_00", 6000, 9000, "Send it by Friday.", 0.8),
    ]
    for seq, (label, start, end, text, confidence) in enumerate(texts, start=1):
        db.add(
            TranscriptSegment(
                organization_id=organization.id,
                meeting_id=rec.meeting_id,
                seq=seq,
                speaker_label=label,
                start_ms=start,
                end_ms=end,
                text=text,
                language="en",
                confidence=confidence,
                is_overlap=False,
            )
        )
    for label in ("SPEAKER_00", "SPEAKER_01"):
        db.add(
            SpeakerMapping(
                meeting_id=rec.meeting_id,
                speaker_label=label,
                organization_id=organization.id,
                user_id=None,
                confirmed=False,
            )
        )
    db.flush()
    return meeting_id, recording_id


def _transcript(client, token, meeting_id, **params):
    return client.get(
        f"/api/v1/meetings/{meeting_id}/transcript", params=params, headers=_auth(token)
    )


def _map(client, token, meeting_id, mappings, skip=None):
    body = {"mappings": mappings}
    if skip is not None:
        body["skip"] = skip
    return client.put(
        f"/api/v1/meetings/{meeting_id}/speaker-mapping", json=body, headers=_auth(token)
    )


# ---------------------------------------------------------------------------
# EP-24
# ---------------------------------------------------------------------------


def test_participants_read_the_transcript_in_order_and_paged(client, org, uploaded):
    _org, people = org
    meeting_id, _ = uploaded

    resp = _transcript(client, people["EMPLOYEE"][1], meeting_id, page=1, pageSize=2)

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert (body["total"], body["page"], body["pageSize"]) == (3, 1, 2)
    first, second = body["items"]
    assert (first["seq"], first["speakerLabel"], first["text"]) == (
        1,
        "SPEAKER_00",
        "Let's start with the report.",
    )
    assert (first["speakerUserId"], first["speakerConfirmed"]) == (None, False)  # not mapped
    assert (first["lowConfidence"], second["lowConfidence"]) == (False, True)  # 0.3 < 0.5
    assert first["id"].isdigit() and first["language"] == "en"
    page2 = _transcript(client, people["EMPLOYEE"][1], meeting_id, page=2, pageSize=2).json()
    assert [s["seq"] for s in page2["items"]] == [3]


def test_transcript_access_follows_the_meeting(client, db, settings, org, uploaded):
    _org, people = org
    meeting_id, _ = uploaded
    assert _transcript(client, people["CEO"][1], meeting_id).status_code == 200
    resp = _transcript(client, people["EMPLOYEE_2"][1], meeting_id)  # not invited
    assert (resp.status_code, resp.json()["code"]) == (403, "NO_ACCESS")
    resp = _transcript(client, people["SUPER_ADMIN"][1], meeting_id)
    assert resp.status_code == 403  # BR-07: never meeting content
    _, _, other_token, _ = _create_org_and_admin(db, settings)
    assert _transcript(client, other_token, meeting_id).status_code in (403, 404)


# ---------------------------------------------------------------------------
# EP-25
# ---------------------------------------------------------------------------


def test_the_organizer_sees_each_speaker_with_time_and_samples(client, db, org, uploaded):
    _org, people = org
    meeting_id, _ = uploaded

    resp = client.get(
        f"/api/v1/meetings/{meeting_id}/speakers", headers=_auth(people["PROJECT_MANAGER"][1])
    )

    assert resp.status_code == 200, resp.text
    s0, s1 = resp.json()
    assert (s0["label"], s0["speechSeconds"], len(s0["sampleSegmentIds"])) == ("SPEAKER_00", 7, 2)
    assert (s1["label"], s1["speechSeconds"], s1["userId"], s1["confirmed"]) == (
        "SPEAKER_01",
        2,
        None,
        False,
    )
    # Only the organizer: not a participant, not even the CEO.
    url = f"/api/v1/meetings/{meeting_id}/speakers"
    assert client.get(url, headers=_auth(people["EMPLOYEE"][1])).status_code == 403
    resp = client.get(url, headers=_auth(people["CEO"][1]))
    assert (resp.status_code, resp.json()["code"]) == (403, "ORGANIZER_ONLY")


def test_saving_the_mapping_names_the_speakers_and_queues_the_analysis(
    client, db, org, queue, uploaded
):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting_id, recording_id = uploaded
    queue.enqueued.clear()

    resp = _map(
        client,
        token,
        meeting_id,
        [{"label": "SPEAKER_00", "userId": str(pm.id)}, {"label": "SPEAKER_01", "userId": None}],
    )

    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "ANALYZING"
    job = db.scalars(
        select(ProcessingJob)
        .where(ProcessingJob.recording_id == uuid.UUID(recording_id))
        .order_by(ProcessingJob.created_at.desc())
    ).first()
    assert job.stage == JobStage.ANALYZE and queue.enqueued == [job.id]

    items = _transcript(client, token, meeting_id).json()["items"]
    assert [(s["speakerUserId"], s["speakerConfirmed"]) for s in items] == [
        (str(pm.id), True),
        (None, True),  # mapped to Unknown
        (str(pm.id), True),
    ]
    # BR-13: the segments themselves are unchanged.
    db.expire_all()
    assert all(s.speaker_user_id is None for s in db.scalars(select(TranscriptSegment)))
    # Done once: the recording no longer waits for a mapping.
    resp = _map(client, token, meeting_id, [])
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")


def test_a_ready_meeting_can_be_corrected_and_is_analysed_again(client, db, org, queue, uploaded):
    # UC-11 1.a, ISSUES #26: only Awaiting Speaker Mapping and Ready accept a mapping.
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting_id, recording_id = uploaded
    rec = db.get(Recording, uuid.UUID(recording_id))
    for status in (ProcessingStatus.TRANSCRIBING, ProcessingStatus.ANALYZING):
        rec.status = status
        db.flush()
        resp = _map(client, token, meeting_id, [], skip=True)
        assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE"), status
    rec.status = ProcessingStatus.READY
    db.flush()
    queue.enqueued.clear()

    resp = _map(client, token, meeting_id, [{"label": "SPEAKER_01", "userId": str(pm.id)}])

    assert (resp.status_code, resp.json()["status"]) == (200, "ANALYZING")
    assert len(queue.enqueued) == 1
    items = _transcript(client, token, meeting_id).json()["items"]
    assert items[1]["speakerUserId"] == str(pm.id)


def test_mapping_rules(client, org, uploaded):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    outsider, _ = people["EMPLOYEE_2"]  # in the organization, not in the meeting
    meeting_id, _ = uploaded
    cases = [
        ([{"label": "SPEAKER_09", "userId": None}], "INVALID_MAPPING"),
        ([{"label": "SPEAKER_00", "userId": None}] * 2, "INVALID_MAPPING"),
        ([{"label": "SPEAKER_00", "userId": str(outsider.id)}], "INVALID_PARTICIPANT"),
    ]
    for mappings, code in cases:
        resp = _map(client, token, meeting_id, mappings)
        assert (resp.status_code, resp.json()["code"]) == (400, code), mappings
    resp = _map(client, people["CEO"][1], meeting_id, [])
    assert (resp.status_code, resp.json()["code"]) == (403, "ORGANIZER_ONLY")


def test_skipping_leaves_the_speakers_unconfirmed(client, db, org, uploaded):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    meeting_id, _ = uploaded

    resp = _map(client, token, meeting_id, [{"label": "SPEAKER_00", "userId": None}], skip=True)

    assert (resp.status_code, resp.json()["status"]) == (200, "ANALYZING")
    db.expire_all()
    assert [m.confirmed for m in db.scalars(select(SpeakerMapping))] == [False, False]


def test_a_queue_failure_after_mapping_retries_the_analysis(client, db, org, uploaded):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    meeting_id, recording_id = uploaded
    app.dependency_overrides[get_job_queue] = lambda: BrokenQueue()
    resp = _map(client, token, meeting_id, [], skip=True)
    assert (resp.json()["status"], resp.json()["failedStage"]) == ("FAILED", "queue")

    app.dependency_overrides[get_job_queue] = FakeJobQueue
    resp = client.post(f"/api/v1/recordings/{recording_id}/retry", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    newest = db.scalars(
        select(ProcessingJob)
        .where(ProcessingJob.recording_id == uuid.UUID(recording_id))
        .order_by(ProcessingJob.created_at.desc())
    ).first()
    assert newest.stage == JobStage.ANALYZE  # not the transcription again


def test_live_meetings_have_no_speaker_labels(client, db, org, uploaded):
    _org, people = org
    meeting_id, recording_id = uploaded
    db.get(Recording, uuid.UUID(recording_id)).source = RecordingSource.LIVE
    db.flush()
    resp = client.get(
        f"/api/v1/meetings/{meeting_id}/speakers", headers=_auth(people["PROJECT_MANAGER"][1])
    )
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")
