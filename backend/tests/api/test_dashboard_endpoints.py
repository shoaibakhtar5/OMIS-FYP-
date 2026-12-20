"""Dashboard: EP-35 (SRS Table 17, FR-DB-01 to FR-DB-11, BR-07, BR-08).

Each role gets its own widgets, holding only what the user may see (FR-DB-05) and
only data of the user's organization (NFR-SEC-05).
"""

from datetime import UTC, date, datetime, timedelta

import pytest

from app.core.enums import (
    AnalysisLanguage,
    MeetingStatus,
    ProcessingStatus,
    RecordingSource,
    SourceItemType,
    TaskOrigin,
    TaskStatus,
)
from app.models.content import AnalysisResult, Decision, Risk, SourceRef, TranscriptSegment
from app.models.meeting import MeetingParticipant
from app.models.workflow import Task
from tests.api import test_meetings_endpoints as meetings
from tests.conftest import _create_org_and_admin

org = meetings.org
_auth = meetings._auth
URL = "/api/v1/dashboard"
NOW = datetime.now(UTC)
TODAY = NOW.date()


def _meeting(
    db, organization, organizer, invited, *, days_ago=1, status=MeetingStatus.ENDED, title="Weekly"
):
    return meetings._add_meeting(
        db,
        organization.id,
        organizer.id,
        [u.id for u in invited],
        status=status,
        start=NOW - timedelta(days=days_ago),
        title=title,
    )


def _task(db, meeting, status, *, owner=None, due: date | None = None, title="Task", age_days=0):
    task = Task(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        title=title,
        status=status,
        origin=TaskOrigin.SYSTEM,
        owner_id=owner.id if owner else None,
        due_date=due,
        created_at=NOW - timedelta(days=age_days),
    )
    db.add(task)
    db.flush()
    return task


def _analysis(db, meeting, *, summary="Planned the launch."):
    analysis = AnalysisResult(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        run_number=1,
        is_current=True,
        summary=summary,
        language=AnalysisLanguage.EN,
        model_name="qwen3:8b",
        model_version="test",
        prompt_version="v1",
    )
    db.add(analysis)
    db.flush()
    return analysis


def _get(client, token, **params):
    resp = client.get(URL, headers=_auth(token), params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_every_organization_role_gets_its_own_dashboard(client, org):
    _org, people = org
    for role in ("CEO", "PROJECT_MANAGER", "EMPLOYEE", "HR_MANAGER", "MARKETING_MANAGER"):
        assert _get(client, people[role][1])["kind"] == role
    # The platform Super Admin has no dashboard and never sees meeting content (BR-07).
    resp = client.get(URL, headers=_auth(people["SUPER_ADMIN"][1]))
    assert resp.status_code == 403


def test_ceo_sees_the_whole_organization_and_nothing_of_others(client, db, settings, org):
    organization, people = org
    pm, employee = people["PROJECT_MANAGER"][0], people["EMPLOYEE"][0]
    meeting = _meeting(db, organization, pm, [employee], title="Launch review")
    analysis = _analysis(db, meeting)
    segment = TranscriptSegment(
        organization_id=organization.id,
        meeting_id=meeting.id,
        seq=1,
        speaker_user_id=employee.id,
        start_ms=0,
        end_ms=1000,
        text="The server may not be ready.",
        is_overlap=False,
    )
    decision = Decision(
        organization_id=organization.id, analysis_id=analysis.id, statement="Launch Monday."
    )
    risk = Risk(
        organization_id=organization.id, analysis_id=analysis.id, description="Server not ready."
    )
    db.add_all([segment, decision, risk])
    db.flush()
    db.add(
        SourceRef(
            organization_id=organization.id,
            item_type=SourceItemType.RISK,
            item_id=risk.id,
            segment_id=segment.id,
        )
    )
    _task(db, meeting, TaskStatus.APPROVED, owner=employee)
    _task(db, meeting, TaskStatus.SUGGESTED, age_days=8)  # review overdue (FR-TM-14)
    _task(db, meeting, TaskStatus.SUGGESTED, age_days=1)
    # Another organization's meeting and task must not count (NFR-SEC-05).
    other, other_ceo, _token, _ = _create_org_and_admin(db, settings)
    _task(db, _meeting(db, other, other_ceo, []), TaskStatus.APPROVED)

    data = _get(client, people["CEO"][1])

    assert [(m["title"], m["summary"]) for m in data["latestMeetings"]] == [
        ("Launch review", "Planned the launch.")
    ]
    assert [(d["statement"], d["meetingTitle"]) for d in data["decisions"]] == [
        ("Launch Monday.", "Launch review")
    ]
    assert [(r["description"], r["raisedBy"]) for r in data["openRisks"]] == [
        ("Server not ready.", employee.name)
    ]
    assert data["tasksByStatus"] == {
        "SUGGESTED": 2,
        "APPROVED": 1,
        "REJECTED": 0,
        "IN_PROGRESS": 0,
        "COMPLETED": 0,
    }
    assert data["reviewOverdue"] == 1


def test_ceo_decisions_follow_the_period_and_the_date_filter(client, db, org):
    organization, people = org
    pm = people["PROJECT_MANAGER"][0]
    for days_ago, statement in ((3, "Recent decision"), (60, "Old decision")):
        analysis = _analysis(db, _meeting(db, organization, pm, [], days_ago=days_ago))
        db.add(
            Decision(organization_id=organization.id, analysis_id=analysis.id, statement=statement)
        )
    db.flush()
    token = people["CEO"][1]

    def statements(**params):
        return [d["statement"] for d in _get(client, token, **params)["decisions"]]

    assert statements() == ["Recent decision"]  # last 30 days by default
    assert statements(days=90) == ["Recent decision", "Old decision"]  # newest first
    since = (NOW - timedelta(days=90)).isoformat()
    until = (NOW - timedelta(days=30)).isoformat()
    assert statements(**{"from": since, "to": until}) == ["Old decision"]


def test_a_date_without_a_time_zone_is_read_in_the_organizations_time_zone(client, db, org):
    """A plain date or time used to crash (500). It is now read as Asia/Karachi time,
    the organization's default time zone."""
    organization, people = org
    pm = people["PROJECT_MANAGER"][0]
    day = (NOW - timedelta(days=10)).date()
    late = datetime(day.year, day.month, day.day, 20, 0, tzinfo=UTC)  # 01:00 next day in PKT
    meeting = meetings._add_meeting(
        db, organization.id, pm.id, [], status=MeetingStatus.ENDED, start=late
    )
    analysis = _analysis(db, meeting)
    db.add(Decision(organization_id=organization.id, analysis_id=analysis.id, statement="Late"))
    db.flush()
    token = people["CEO"][1]
    next_day = (day + timedelta(days=1)).isoformat()

    def statements(**params):
        return [d["statement"] for d in _get(client, token, **params)["decisions"]]

    assert statements(**{"from": next_day}) == ["Late"]  # midnight in Karachi
    assert statements(**{"from": f"{next_day}T00:00:00"}) == ["Late"]
    assert statements(**{"from": day.isoformat(), "to": f"{next_day}T00:30:00"}) == []
    assert statements(**{"from": f"{next_day}T00:00:00Z"}) == []  # with a zone: as given


def test_pm_sees_tasks_of_own_meetings_and_reviews_only_meetings_they_organize(client, db, org):
    organization, people = org
    pm, ceo = people["PROJECT_MANAGER"][0], people["CEO"][0]
    employee, employee_2 = people["EMPLOYEE"][0], people["EMPLOYEE_2"][0]
    own = _meeting(db, organization, pm, [employee], title="PM meeting")
    invited = _meeting(db, organization, ceo, [pm, employee_2], days_ago=2, title="CEO meeting")
    elsewhere = _meeting(db, organization, ceo, [employee], title="Not the PM's")
    late = _task(
        db, own, TaskStatus.APPROVED, owner=employee, due=TODAY - timedelta(days=2), title="Late"
    )
    _task(
        db, own, TaskStatus.IN_PROGRESS, owner=employee, due=TODAY + timedelta(days=5), title="Soon"
    )
    _task(db, invited, TaskStatus.APPROVED, owner=employee_2, title="No date")
    _task(db, own, TaskStatus.COMPLETED, owner=employee)  # not open
    _task(db, own, TaskStatus.SUGGESTED)  # to review: the PM organized it
    _task(db, invited, TaskStatus.SUGGESTED)  # the CEO reviews this one, not the PM
    _task(db, elsewhere, TaskStatus.APPROVED, owner=employee)  # the PM is not in this meeting

    data = _get(client, people["PROJECT_MANAGER"][1])

    assert [t["title"] for t in data["openTasks"]] == ["Late", "Soon", "No date"]  # by due date
    assert [(t["id"], t["overdue"]) for t in data["overdueTasks"]] == [(str(late.id), True)]
    assert data["reviewQueueCount"] == 1
    assert [(a["user"]["name"], a["count"]) for a in data["openTasksPerAssignee"]] == [
        (employee.name, 2),
        (employee_2.name, 1),
    ]
    assert [m["title"] for m in data["recentMeetings"]] == ["PM meeting", "CEO meeting"]


def test_employee_sees_own_tasks_and_meetings(client, db, org):
    organization, people = org
    pm = people["PROJECT_MANAGER"][0]
    employee, employee_2 = people["EMPLOYEE"][0], people["EMPLOYEE_2"][0]
    upload = _meeting(db, organization, pm, [employee], days_ago=2, title="Uploaded")
    live_joined = _meeting(db, organization, pm, [employee], days_ago=3, title="Joined live")
    live_missed = _meeting(db, organization, pm, [employee], days_ago=4, title="Missed live")
    for m in (live_joined, live_missed):
        rec = meetings._add_recording(db, m, source=RecordingSource.LIVE)
        rec.status = ProcessingStatus.READY
    db.get(MeetingParticipant, (live_joined.id, employee.id)).first_joined_at = NOW
    upcoming = _meeting(
        db, organization, pm, [employee], status=MeetingStatus.SCHEDULED, days_ago=-1, title="Next"
    )
    _task(
        db,
        upload,
        TaskStatus.APPROVED,
        owner=employee,
        due=TODAY - timedelta(days=1),
        title="Mine, late",
    )
    _task(db, upload, TaskStatus.APPROVED, owner=employee_2, title="Not mine")
    _task(db, upload, TaskStatus.SUGGESTED, owner=employee, title="Not approved yet")  # BR-02

    data = _get(client, people["EMPLOYEE"][1])

    assert [t["title"] for t in data["openTasks"]] == ["Mine, late"]
    assert [t["title"] for t in data["overdueTasks"]] == ["Mine, late"]
    assert [m["id"] for m in data["upcomingMeetings"]] == [str(upcoming.id)]
    # Attended: an uploaded meeting they took part in, a live one only if they joined.
    assert [m["title"] for m in data["recentMeetings"]] == ["Uploaded", "Joined live"]
    assert data["recentMeetings"][1]["processingStatus"] == "READY"


def test_hr_sees_participation_by_department_never_per_person(client, db, org):
    organization, people = org
    hr = people["HR_MANAGER"][0]
    employee, employee_2 = people["EMPLOYEE"][0], people["EMPLOYEE_2"][0]
    employee.department, employee_2.department = "Engineering", "Engineering"
    people["MARKETING_MANAGER"][0].department = "Engineering"  # 3 people: big enough
    pm = people["PROJECT_MANAGER"][0]
    pm.department = "Delivery"  # one person: would point to them (BR-08)
    live = _meeting(db, organization, pm, [employee, employee_2])
    meetings._add_recording(db, live, source=RecordingSource.LIVE)
    for user in (employee, employee_2):
        db.get(MeetingParticipant, (live.id, user.id)).first_joined_at = NOW
    db.add(
        TranscriptSegment(
            organization_id=organization.id,
            meeting_id=live.id,
            seq=1,
            speaker_user_id=employee.id,
            start_ms=0,
            end_ms=1000,
            text="Status update.",
            is_overlap=False,
        )
    )
    own = _meeting(db, organization, hr, [employee], title="HR meeting")
    _task(db, own, TaskStatus.APPROVED, owner=employee, title="Prepare the survey")
    _task(db, own, TaskStatus.SUGGESTED, title="Not approved")
    db.flush()

    resp = client.get(URL, headers=_auth(people["HR_MANAGER"][1]))
    data = resp.json()

    by_department = {d["department"]: d for d in data["participationByDepartment"]}
    assert by_department["Engineering"] == {
        "department": "Engineering",
        "meetingsHeld": 1,
        "averageParticipants": 2.0,
        "speakingShare": 0.5,  # one of the two invited engineers spoke
    }
    assert set(by_department) == {"Engineering"}  # Delivery alone is too small to show
    for user in (employee, employee_2):  # BR-08: no person is named
        assert user.name not in resp.text and str(user.id) not in str(
            data["participationByDepartment"]
        )
    assert [m["title"] for m in data["ownMeetings"]] == ["HR meeting"]
    assert [t["title"] for t in data["ownMeetingTasks"]] == ["Prepare the survey"]


def test_hr_sees_small_departments_only_together(client, db, org):
    """BR-08: three one-person departments are shown as one row, never by name."""
    organization, people = org
    pm, ceo, employee = (people[r][0] for r in ("PROJECT_MANAGER", "CEO", "EMPLOYEE"))
    pm.department, ceo.department, employee.department = "Delivery", "Finance", "Legal"
    live = _meeting(db, organization, pm, [ceo, employee])
    meetings._add_recording(db, live, source=RecordingSource.LIVE)
    for user in (ceo, employee):
        db.get(MeetingParticipant, (live.id, user.id)).first_joined_at = NOW
    db.flush()

    data = _get(client, people["HR_MANAGER"][1])

    assert data["participationByDepartment"] == [
        {
            "department": "Other departments",
            "meetingsHeld": 1,
            "averageParticipants": 2.0,  # the organizer did not join
            "speakingShare": 0.0,
        }
    ]


def test_marketing_sees_open_tasks_of_their_department(client, db, org):
    organization, people = org
    marketing = people["MARKETING_MANAGER"][0]
    employee, employee_2 = people["EMPLOYEE"][0], people["EMPLOYEE_2"][0]
    marketing.department, employee.department, employee_2.department = (
        "Marketing",
        "Marketing",
        "Sales",
    )
    meeting = _meeting(db, organization, people["CEO"][0], [employee, employee_2])
    _task(db, meeting, TaskStatus.IN_PROGRESS, owner=employee, title="Campaign brief")
    _task(db, meeting, TaskStatus.APPROVED, owner=employee_2, title="Sales call")
    _task(db, meeting, TaskStatus.COMPLETED, owner=employee, title="Done already")
    db.flush()

    data = _get(client, people["MARKETING_MANAGER"][1])

    assert [(t["title"], t["owner"]["name"]) for t in data["departmentOpenTasks"]] == [
        ("Campaign brief", employee.name)
    ]


def test_one_widget_loads_on_its_own(client, db, org):
    _org, people = org
    token = people["PROJECT_MANAGER"][1]

    assert _get(client, token, widget="reviewQueueCount") == {
        "kind": "PROJECT_MANAGER",
        "reviewQueueCount": 0,
    }
    for widget in ("openRisks", "nonsense", "kind"):  # another role's widget, or none
        resp = client.get(URL, headers=_auth(token), params={"widget": widget})
        assert (resp.status_code, resp.json()["code"]) == (400, "UNKNOWN_WIDGET"), widget


@pytest.mark.parametrize("days", [1, 31])
def test_only_7_30_or_90_days(client, org, days):
    _org, people = org
    resp = client.get(URL, headers=_auth(people["CEO"][1]), params={"days": days})
    assert resp.status_code == 422
