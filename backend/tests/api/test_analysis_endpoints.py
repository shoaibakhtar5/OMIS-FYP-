"""Analysis: EP-26 (FR-MA-09, FR-TM-16, BR-07, SRS Table 15).

The worker writes the analysis (plan Step 4b); here it is added to the database
directly, and the tests check who may read it, the source links and the re-run.
"""

import uuid

import pytest
from sqlalchemy import select

from app.core.enums import (
    AnalysisLanguage,
    JobStage,
    MeetingStatus,
    ProcessingStatus,
    SourceItemType,
)
from app.models.content import (
    AnalysisResult,
    Decision,
    Risk,
    SourceRef,
    SpeakerMapping,
    TranscriptSegment,
)
from app.models.meeting import ProcessingJob
from tests.api import test_meetings_endpoints as meetings
from tests.api import test_recordings_endpoints as recordings
from tests.conftest import _create_org_and_admin

org = meetings.org
queue = recordings.queue
_auth = meetings._auth


@pytest.fixture()
def analysed(db, org):
    """An ended meeting organized by the PM (EMPLOYEE invited), Ready, with two runs
    of the analysis: an old one and the current one."""
    organization, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = meetings._add_meeting(
        db, organization.id, pm.id, [employee.id], status=MeetingStatus.ENDED
    )
    rec = meetings._add_recording(db, meeting)
    rec.status = ProcessingStatus.READY
    segment = TranscriptSegment(
        organization_id=organization.id,
        meeting_id=meeting.id,
        seq=1,
        speaker_label="SPEAKER_01",
        start_ms=0,
        end_ms=3000,
        text="We will launch on Monday, but the server is not ready.",
        language="en",
        is_overlap=False,
    )
    db.add(segment)
    db.add(
        SpeakerMapping(
            meeting_id=meeting.id,
            speaker_label="SPEAKER_01",
            organization_id=organization.id,
            user_id=employee.id,
            confirmed=True,
        )
    )
    for run, current in ((1, False), (2, True)):
        db.add(
            AnalysisResult(
                organization_id=organization.id,
                meeting_id=meeting.id,
                run_number=run,
                is_current=current,
                summary=f"Summary of run {run}.",
                language=AnalysisLanguage.EN,
                model_name="qwen3:8b",
                model_version="test",
                prompt_version="v1",
            )
        )
    db.flush()
    current = db.scalar(select(AnalysisResult).where(AnalysisResult.is_current.is_(True)))
    decision = Decision(
        organization_id=organization.id, analysis_id=current.id, statement="Launch on Monday."
    )
    risk = Risk(
        organization_id=organization.id,
        analysis_id=current.id,
        description="The server may not be ready.",
        raised_by_label="SPEAKER_01",
    )
    unmapped = Risk(
        organization_id=organization.id,
        analysis_id=current.id,
        description="Nobody owns the release notes.",
        raised_by_label="SPEAKER_02",
    )
    db.add_all([decision, risk, unmapped])
    db.flush()
    for item_type, item in ((SourceItemType.DECISION, decision), (SourceItemType.RISK, risk)):
        db.add(
            SourceRef(
                organization_id=organization.id,
                item_type=item_type,
                item_id=item.id,
                segment_id=segment.id,
            )
        )
    db.flush()
    return meeting, rec, segment


def test_participants_read_the_current_analysis_with_its_sources(client, org, analysed):
    _org, people = org
    meeting, _rec, segment = analysed

    resp = client.get(
        f"/api/v1/meetings/{meeting.id}/analysis", headers=_auth(people["EMPLOYEE"][1])
    )

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert (data["runNumber"], data["summary"], data["language"]) == (2, "Summary of run 2.", "en")
    assert (data["modelName"], data["promptVersion"]) == ("qwen3:8b", "v1")
    assert [(d["statement"], d["sourceSegmentIds"]) for d in data["decisions"]] == [
        ("Launch on Monday.", [str(segment.id)])
    ]
    raised = {r["description"]: (r["raisedBy"], r["sourceSegmentIds"]) for r in data["risks"]}
    assert raised == {
        "The server may not be ready.": (people["EMPLOYEE"][0].name, [str(segment.id)]),
        "Nobody owns the release notes.": ("SPEAKER_02", []),  # not mapped: the label
    }


def test_who_may_read_the_analysis(client, db, settings, org, analysed):
    _org, people = org
    meeting, _rec, _segment = analysed
    url = f"/api/v1/meetings/{meeting.id}/analysis"

    assert client.get(url, headers=_auth(people["CEO"][1])).status_code == 200
    resp = client.get(url, headers=_auth(people["EMPLOYEE_2"][1]))  # not invited
    assert (resp.status_code, resp.json()["code"]) == (403, "NO_ACCESS")
    assert client.get(url, headers=_auth(people["SUPER_ADMIN"][1])).status_code == 403
    _other, _ceo, other_token, _ = _create_org_and_admin(db, settings)
    assert client.get(url, headers=_auth(other_token)).status_code == 404


def test_no_analysis_yet_is_not_ready(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting = meetings._add_meeting(db, organization.id, pm.id, [], status=MeetingStatus.ENDED)

    resp = client.get(f"/api/v1/meetings/{meeting.id}/analysis", headers=_auth(token))

    assert (resp.status_code, resp.json()["code"]) == (404, "NOT_READY")


def test_the_organizer_runs_the_analysis_again_on_a_ready_meeting(client, db, org, queue, analysed):
    _org, people = org
    meeting, rec, _segment = analysed
    url = f"/api/v1/meetings/{meeting.id}/analysis/rerun"

    for role, code in (("CEO", "ORGANIZER_ONLY"), ("MARKETING_MANAGER", "NO_ACCESS")):
        resp = client.post(url, headers=_auth(people[role][1]))  # not the organizer
        assert (resp.status_code, resp.json()["code"]) == (403, code), role
    assert client.post(url, headers=_auth(people["EMPLOYEE"][1])).status_code == 403

    resp = client.post(url, headers=_auth(people["PROJECT_MANAGER"][1]))

    assert (resp.status_code, resp.json()["status"]) == (200, "ANALYZING")
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.recording_id == rec.id))
    assert job.stage == JobStage.ANALYZE and queue.enqueued == [job.id]
    # Already analysing: not Ready, so not again.
    resp = client.post(url, headers=_auth(people["PROJECT_MANAGER"][1]))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")


def test_rerun_needs_a_recording(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting = meetings._add_meeting(db, organization.id, pm.id, [], status=MeetingStatus.ENDED)
    resp = client.post(f"/api/v1/meetings/{meeting.id}/analysis/rerun", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")
    resp = client.post(f"/api/v1/meetings/{uuid.uuid4()}/analysis/rerun", headers=_auth(token))
    assert resp.status_code == 404


def _segment(db, meeting, seq, text, *, label=None, user_id=None):
    segment = TranscriptSegment(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        seq=seq,
        speaker_label=label,
        speaker_user_id=user_id,
        start_ms=seq * 1000,
        end_ms=seq * 1000 + 900,
        text=text,
        language="en",
        is_overlap=False,
    )
    db.add(segment)
    db.flush()
    return segment


def _cite(db, item_type, item, segment):
    db.add(
        SourceRef(
            organization_id=segment.organization_id,
            item_type=item_type,
            item_id=item.id,
            segment_id=segment.id,
        )
    )
    db.flush()


def test_items_come_in_transcript_order(client, db, org, analysed):
    _org, people = org
    meeting, _rec, _first = analysed
    current = db.scalar(select(AnalysisResult).where(AnalysisResult.is_current.is_(True)))
    later = _segment(db, meeting, 9, "Hire a tester.", label="SPEAKER_01")
    earlier = _segment(db, meeting, 5, "Freeze the scope.", label="SPEAKER_01")
    # Added in the wrong order on purpose: ids are random, so only the cited
    # passage can give the order.
    for statement, segment in (("Hire a tester.", later), ("Freeze the scope.", earlier)):
        decision = Decision(
            organization_id=meeting.organization_id, analysis_id=current.id, statement=statement
        )
        db.add(decision)
        db.flush()
        _cite(db, SourceItemType.DECISION, decision, segment)

    resp = client.get(
        f"/api/v1/meetings/{meeting.id}/analysis", headers=_auth(people["EMPLOYEE"][1])
    )

    assert [d["statement"] for d in resp.json()["decisions"]] == [
        "Launch on Monday.",  # segment 1
        "Freeze the scope.",  # segment 5
        "Hire a tester.",  # segment 9
    ]


def test_a_live_meeting_risk_is_raised_by_the_track_owner(client, db, org):
    """Live segments carry the user and no label (no diarization): the name comes
    from the cited segment, not from a speaker mapping."""
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = meetings._add_meeting(
        db, organization.id, pm.id, [employee.id], status=MeetingStatus.ENDED
    )
    segment = _segment(db, meeting, 1, "The vendor may be late.", user_id=employee.id)
    analysis = AnalysisResult(
        organization_id=organization.id,
        meeting_id=meeting.id,
        run_number=1,
        is_current=True,
        summary="Vendor talk.",
        language=AnalysisLanguage.EN,
        model_name="qwen3:8b",
        model_version="test",
        prompt_version="v1",
    )
    db.add(analysis)
    db.flush()
    risk = Risk(
        organization_id=organization.id,
        analysis_id=analysis.id,
        description="The vendor may be late.",
        raised_by_label=None,
    )
    db.add(risk)
    db.flush()
    _cite(db, SourceItemType.RISK, risk, segment)

    resp = client.get(f"/api/v1/meetings/{meeting.id}/analysis", headers=_auth(token))

    assert [r["raisedBy"] for r in resp.json()["risks"]] == [employee.name]


def test_a_failed_analysis_can_be_retried_after_the_file_was_deleted(
    client, db, org, queue, analysed
):
    """Only transcription needs the audio: a meeting whose file was deleted and whose
    re-run failed must not be stuck as Failed (re-run needs Ready, retry needs a file)."""
    _org, people = org
    _meeting, rec, _segment = analysed
    rec.file_path = None
    rec.file_deleted_at = rec.created_at
    rec.status = ProcessingStatus.FAILED
    rec.failed_stage = "analyze"
    db.flush()

    resp = client.post(
        f"/api/v1/recordings/{rec.id}/retry", headers=_auth(people["PROJECT_MANAGER"][1])
    )

    assert resp.status_code == 200, resp.text
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.recording_id == rec.id))
    assert job.stage == JobStage.ANALYZE and queue.enqueued == [job.id]
