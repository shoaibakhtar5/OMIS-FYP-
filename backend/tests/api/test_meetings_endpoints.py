"""Meetings: EP-14 to EP-16 (FR-MM-01 to 03, UC-07, UC-08, UC-11, UC-12).

Covers roles (BR-15, BR-07, SRS Table 15), organization isolation (NFR-SEC-05),
the state rules of FR-MM-02 and the delete rule of BR-10.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.enums import (
    MeetingLanguage,
    MeetingStatus,
    NotificationType,
    ProcessingStatus,
    RecordingSource,
    TaskOrigin,
    TaskStatus,
    UserRole,
    UserStatus,
)
from app.models.meeting import Meeting, MeetingHistory, MeetingParticipant, Recording
from app.models.workflow import AuditEvent, Notification, Task
from tests.conftest import _create_org_and_admin, _create_platform_admin, _create_user

BASE = "/api/v1/meetings"
MANAGERS = [
    UserRole.CEO,
    UserRole.PROJECT_MANAGER,
    UserRole.HR_MANAGER,
    UserRole.MARKETING_MANAGER,
]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _future(hours: int = 24) -> str:
    return (datetime.now(UTC) + timedelta(hours=hours)).isoformat()


def _body(participant_ids, **overrides) -> dict:
    body = {
        "title": "Sprint planning",
        "agenda": "Plan the sprint",
        "scheduledStart": _future(),
        "expectedMinutes": 45,
        "language": "en",
        "participantIds": [str(p) for p in participant_ids],
    }
    body.update(overrides)
    return body


@pytest.fixture()
def org(db, settings):
    """One organization with a user of every role (tokens included)."""
    organization, _ceo, _ceo_token, _ = _create_org_and_admin(db, settings)
    people = {"SUPER_ADMIN": _create_platform_admin(db, settings)}  # belongs to no organization
    for role in [*MANAGERS, UserRole.EMPLOYEE]:
        people[role.value] = _create_user(db, settings, organization.id, role)
    people["EMPLOYEE_2"] = _create_user(db, settings, organization.id, UserRole.EMPLOYEE)
    return organization, people


def _add_meeting(
    db,
    org_id,
    organizer_id,
    participant_ids,
    *,
    status=MeetingStatus.SCHEDULED,
    start=None,
    title="Existing meeting",
):
    meeting = Meeting(
        id=uuid.uuid4(),
        organization_id=org_id,
        organizer_id=organizer_id,
        title=title,
        agenda="",
        scheduled_start=start or datetime.now(UTC) + timedelta(days=1),
        expected_minutes=30,
        language=MeetingLanguage.EN,
        status=status,
    )
    db.add(meeting)
    db.flush()
    for uid in {organizer_id, *participant_ids}:
        db.add(MeetingParticipant(meeting_id=meeting.id, user_id=uid, organization_id=org_id))
    db.flush()
    return meeting


def _add_recording(db, meeting, source=RecordingSource.UPLOAD):
    rec = Recording(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        source=source,
        status=ProcessingStatus.QUEUED,
    )
    db.add(rec)
    db.flush()
    return rec


def _add_task(db, meeting, status):
    task = Task(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        title="Follow up",
        status=status,
        origin=TaskOrigin.SYSTEM,
    )
    db.add(task)
    db.flush()
    return task


# ---------------------------------------------------------------------------
# EP-14 POST /meetings (FR-MM-01, BR-15)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", MANAGERS)
def test_managers_can_schedule_and_become_organizer(client, org, role):
    _org, people = org
    organizer, token = people[role.value]
    employee, _ = people["EMPLOYEE"]

    resp = client.post(BASE, json=_body([employee.id]), headers=_auth(token))

    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["status"] == "SCHEDULED"
    assert data["organizer"] == {"id": str(organizer.id), "name": organizer.name}
    # The organizer is always a participant, listed first.
    assert [p["id"] for p in data["participants"]] == [str(organizer.id), str(employee.id)]
    assert data["joinLink"] == f"/meetings/{data['id']}/join"
    assert data["recording"] is None
    assert data["orgId"] == str(_org.id)


@pytest.mark.parametrize("role", ["EMPLOYEE", "SUPER_ADMIN"])
def test_employee_and_super_admin_cannot_schedule(client, org, role):
    _org, people = org
    _, token = people[role]
    other, _ = people["CEO"]
    resp = client.post(BASE, json=_body([other.id]), headers=_auth(token))
    assert resp.status_code == 403


def test_schedule_in_the_past_is_refused(client, org):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    past = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
    resp = client.post(BASE, json=_body([employee.id], scheduledStart=past), headers=_auth(token))
    assert resp.status_code == 400
    assert resp.json()["code"] == "PAST_DATE"


def test_schedule_needs_a_participant_besides_the_organizer(client, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    for ids in ([], [pm.id]):
        resp = client.post(BASE, json=_body(ids), headers=_auth(token))
        assert resp.status_code == 400
        assert resp.json()["code"] == "NO_PARTICIPANTS"


def test_participants_must_be_active_users_of_the_organization(client, db, settings, org):
    _org, people = org
    _, token = people["PROJECT_MANAGER"]
    super_admin, _ = people["SUPER_ADMIN"]
    deactivated, _ = _create_user(
        db, settings, _org.id, UserRole.EMPLOYEE, status=UserStatus.DEACTIVATED
    )
    invited, _ = _create_user(db, settings, _org.id, UserRole.EMPLOYEE, status=UserStatus.INVITED)
    other_org, _, _, _ = _create_org_and_admin(db, settings)
    outsider, _ = _create_user(db, settings, other_org.id, UserRole.EMPLOYEE)

    for bad in (deactivated.id, invited.id, outsider.id, super_admin.id, uuid.uuid4()):
        resp = client.post(BASE, json=_body([bad]), headers=_auth(token))
        assert resp.status_code == 400, bad
        assert resp.json()["code"] == "INVALID_PARTICIPANT"


def test_blank_title_is_refused(client, org):
    _org, people = org
    _, token = people["CEO"]
    employee, _ = people["EMPLOYEE"]
    resp = client.post(BASE, json=_body([employee.id], title="   "), headers=_auth(token))
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# EP-14 GET /meetings (FR-MM-03, SRS Table 15)
# ---------------------------------------------------------------------------


def _ids(resp) -> set[str]:
    return {m["id"] for m in resp.json()["items"]}


def test_list_shows_only_meetings_the_user_may_see(client, db, settings, org):
    _org, people = org
    pm, pm_token = people["PROJECT_MANAGER"]
    employee, emp_token = people["EMPLOYEE"]
    employee2, emp2_token = people["EMPLOYEE_2"]
    _, ceo_token = people["CEO"]
    hr, hr_token = people["HR_MANAGER"]

    invited = _add_meeting(db, _org.id, pm.id, [employee.id])
    not_invited = _add_meeting(db, _org.id, pm.id, [employee2.id])
    hr_meeting = _add_meeting(db, _org.id, hr.id, [employee2.id])
    other_org, _, _, _ = _create_org_and_admin(db, settings)
    other_ceo, _ = _create_user(db, settings, other_org.id, UserRole.CEO)
    other_emp, _ = _create_user(db, settings, other_org.id, UserRole.EMPLOYEE)
    foreign = _add_meeting(db, other_org.id, other_ceo.id, [other_emp.id])

    mine = {str(invited.id), str(not_invited.id), str(hr_meeting.id)}
    assert _ids(client.get(BASE, headers=_auth(ceo_token))) == mine  # CEO: whole org
    assert _ids(client.get(BASE, headers=_auth(pm_token))) == {
        str(invited.id),
        str(not_invited.id),
    }
    assert _ids(client.get(BASE, headers=_auth(emp_token))) == {str(invited.id)}
    assert _ids(client.get(BASE, headers=_auth(emp2_token))) == {
        str(not_invited.id),
        str(hr_meeting.id),
    }
    # HR Manager: only meetings they took part in (SRS Table 15).
    assert _ids(client.get(BASE, headers=_auth(hr_token))) == {str(hr_meeting.id)}
    assert str(foreign.id) not in _ids(client.get(BASE, headers=_auth(ceo_token)))


def test_super_admin_cannot_list_meetings(client, org):
    _org, people = org
    _, token = people["SUPER_ADMIN"]
    resp = client.get(BASE, headers=_auth(token))
    assert resp.status_code == 403


def test_list_filters_sorts_and_pages(client, db, org):
    _org, people = org
    ceo, token = people["CEO"]
    employee, _ = people["EMPLOYEE"]
    day = datetime(2027, 3, 1, 9, 0, tzinfo=UTC)
    early = _add_meeting(db, _org.id, ceo.id, [employee.id], start=day, title="Budget review")
    late = _add_meeting(
        db, _org.id, ceo.id, [employee.id], start=day + timedelta(days=2), title="Design 50%"
    )
    _add_meeting(
        db,
        _org.id,
        ceo.id,
        [employee.id],
        start=day + timedelta(days=1),
        status=MeetingStatus.CANCELLED,
        title="Old sync",
    )

    resp = client.get(BASE, headers=_auth(token))
    assert [m["title"] for m in resp.json()["items"]] == ["Design 50%", "Old sync", "Budget review"]
    assert resp.json()["total"] == 3

    resp = client.get(BASE, params={"status": "CANCELLED"}, headers=_auth(token))
    assert [m["title"] for m in resp.json()["items"]] == ["Old sync"]

    resp = client.get(BASE, params={"q": "budget"}, headers=_auth(token))
    assert _ids(resp) == {str(early.id)}
    # % in the search text is matched literally.
    resp = client.get(BASE, params={"q": "50%"}, headers=_auth(token))
    assert _ids(resp) == {str(late.id)}

    # "to" is exclusive.
    resp = client.get(
        BASE,
        params={"from": day.isoformat(), "to": (day + timedelta(days=2)).isoformat()},
        headers=_auth(token),
    )
    assert [m["title"] for m in resp.json()["items"]] == ["Old sync", "Budget review"]

    resp = client.get(BASE, params={"page": 2, "pageSize": 2}, headers=_auth(token))
    body = resp.json()
    assert (body["page"], body["pageSize"], body["total"]) == (2, 2, 3)
    assert [m["title"] for m in body["items"]] == ["Budget review"]


# ---------------------------------------------------------------------------
# EP-15 GET /meetings/{id}
# ---------------------------------------------------------------------------


def test_get_meeting_access(client, db, settings, org):
    _org, people = org
    pm, pm_token = people["PROJECT_MANAGER"]
    employee, emp_token = people["EMPLOYEE"]
    _, emp2_token = people["EMPLOYEE_2"]
    _, ceo_token = people["CEO"]
    _, hr_token = people["HR_MANAGER"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    url = f"{BASE}/{meeting.id}"

    assert client.get(url, headers=_auth(pm_token)).status_code == 200
    assert client.get(url, headers=_auth(emp_token)).status_code == 200
    assert client.get(url, headers=_auth(ceo_token)).status_code == 200
    for token in (emp2_token, hr_token):
        resp = client.get(url, headers=_auth(token))
        assert resp.status_code == 403
        assert resp.json()["code"] == "NO_ACCESS"

    other_org, _, _, _ = _create_org_and_admin(db, settings)
    _, outsider_ceo_token = _create_user(db, settings, other_org.id, UserRole.CEO)
    resp = client.get(url, headers=_auth(outsider_ceo_token))
    assert resp.status_code == 404  # never reveal another organization's meeting
    assert client.get(f"{BASE}/{uuid.uuid4()}", headers=_auth(ceo_token)).status_code == 404


# ---------------------------------------------------------------------------
# EP-15 PATCH /meetings/{id} (FR-MM-02)
# ---------------------------------------------------------------------------


def test_only_the_organizer_can_edit(client, db, org):
    _org, people = org
    pm, _ = people["PROJECT_MANAGER"]
    mm, mm_token = people["MARKETING_MANAGER"]
    _, ceo_token = people["CEO"]
    employee, emp_token = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id, mm.id])

    for token in (mm_token, ceo_token):
        resp = client.patch(f"{BASE}/{meeting.id}", json={"title": "X"}, headers=_auth(token))
        assert resp.status_code == 403
        assert resp.json()["code"] == "ORGANIZER_ONLY"
    resp = client.patch(f"{BASE}/{meeting.id}", json={"title": "X"}, headers=_auth(emp_token))
    assert resp.status_code == 403  # role cannot edit meetings at all (BR-15)


def test_edit_before_start_changes_everything_and_is_logged(client, db, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    employee2, _ = people["EMPLOYEE_2"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    new_start = _future(48)

    resp = client.patch(
        f"{BASE}/{meeting.id}",
        json={
            "title": "Renamed",
            "scheduledStart": new_start,
            "expectedMinutes": 90,
            "language": "ur",
            "participantIds": [str(employee2.id)],
        },
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert (data["title"], data["expectedMinutes"], data["language"]) == ("Renamed", 90, "ur")
    assert [p["id"] for p in data["participants"]] == [str(pm.id), str(employee2.id)]
    history = db.scalars(
        select(MeetingHistory).where(MeetingHistory.meeting_id == meeting.id)
    ).all()
    assert len(history) == 1
    assert set(history[0].changes) == {
        "title",
        "scheduled_start",
        "expected_minutes",
        "language",
        "participantIds",
    }
    assert history[0].changed_by == pm.id


def test_edit_to_a_past_start_is_refused(client, db, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    past = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    resp = client.patch(f"{BASE}/{meeting.id}", json={"scheduledStart": past}, headers=_auth(token))
    assert resp.status_code == 400
    assert resp.json()["code"] == "PAST_DATE"


def test_after_start_only_title_and_agenda_can_change(client, db, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    employee2, _ = people["EMPLOYEE_2"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id], status=MeetingStatus.IN_PROGRESS)
    url = f"{BASE}/{meeting.id}"

    resp = client.patch(url, json={"title": "New", "agenda": "A"}, headers=_auth(token))
    assert resp.status_code == 200, resp.text
    for change in ({"expectedMinutes": 10}, {"participantIds": [str(employee2.id)]}):
        resp = client.patch(url, json=change, headers=_auth(token))
        assert resp.status_code == 400
        assert resp.json()["code"] == "INVALID_STATE"


def test_participants_of_an_upload_can_still_change(client, db, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    employee2, _ = people["EMPLOYEE_2"]
    upload = _add_meeting(db, _org.id, pm.id, [employee.id])
    _add_recording(db, upload, RecordingSource.UPLOAD)
    live = _add_meeting(db, _org.id, pm.id, [employee.id], status=MeetingStatus.ENDED)
    _add_recording(db, live, RecordingSource.LIVE)
    change = {"participantIds": [str(employee2.id)]}

    resp = client.patch(f"{BASE}/{upload.id}", json=change, headers=_auth(token))
    assert resp.status_code == 200, resp.text
    assert resp.json()["recording"]["source"] == "UPLOAD"
    # With a recording, the start time cannot change any more.
    resp = client.patch(
        f"{BASE}/{upload.id}", json={"scheduledStart": _future()}, headers=_auth(token)
    )
    assert resp.json()["code"] == "INVALID_STATE"
    resp = client.patch(f"{BASE}/{live.id}", json=change, headers=_auth(token))
    assert resp.json()["code"] == "INVALID_STATE"


# ---------------------------------------------------------------------------
# EP-16 POST /meetings/{id}/cancel (FR-MM-02)
# ---------------------------------------------------------------------------


def test_cancel_a_scheduled_meeting(client, db, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])

    resp = client.post(f"{BASE}/{meeting.id}/cancel", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "CANCELLED"
    history = db.scalars(
        select(MeetingHistory).where(MeetingHistory.meeting_id == meeting.id)
    ).all()
    assert [h.changes for h in history] == [{"status": {"from": "SCHEDULED", "to": "CANCELLED"}}]
    resp = client.post(f"{BASE}/{meeting.id}/cancel", headers=_auth(token))
    assert resp.json()["code"] == "INVALID_STATE"  # already cancelled


@pytest.mark.parametrize(
    "status, with_recording",
    [
        (MeetingStatus.IN_PROGRESS, False),
        (MeetingStatus.ENDED, False),
        (MeetingStatus.SCHEDULED, True),
    ],
)
def test_cancel_is_refused_once_started_or_recorded(client, db, org, status, with_recording):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id], status=status)
    if with_recording:
        _add_recording(db, meeting)
    resp = client.post(f"{BASE}/{meeting.id}/cancel", headers=_auth(token))
    assert resp.status_code == 400
    assert resp.json()["code"] == "INVALID_STATE"


def test_only_the_organizer_can_cancel(client, db, org):
    _org, people = org
    pm, _ = people["PROJECT_MANAGER"]
    _, ceo_token = people["CEO"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    resp = client.post(f"{BASE}/{meeting.id}/cancel", headers=_auth(ceo_token))
    assert resp.json()["code"] == "ORGANIZER_ONLY"


# ---------------------------------------------------------------------------
# EP-16 DELETE /meetings/{id} (UC-12, BR-10)
# ---------------------------------------------------------------------------


def test_delete_removes_the_meeting_and_writes_the_audit_log(client, db, org):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    _add_task(db, meeting, TaskStatus.SUGGESTED)  # suggested tasks do not block
    db.add(
        Notification(
            organization_id=_org.id,
            user_id=employee.id,
            type=NotificationType.MEETING_SCHEDULED,
            message="You were invited to a meeting.",
            meeting_id=meeting.id,
        )
    )
    db.flush()
    meeting_id = meeting.id

    resp = client.delete(f"{BASE}/{meeting_id}", headers=_auth(token))

    assert resp.status_code == 204, resp.text
    db.expire_all()
    assert db.get(Meeting, meeting_id) is None
    assert db.scalars(select(Task).where(Task.meeting_id == meeting_id)).all() == []
    # The notification stays, without the link to the deleted meeting.
    note = db.scalars(select(Notification).where(Notification.user_id == employee.id)).one()
    assert note.meeting_id is None
    event = db.scalars(
        select(AuditEvent).where(
            AuditEvent.action == "meeting_deleted", AuditEvent.object_id == str(meeting_id)
        )
    ).one()
    assert (event.actor_id, event.object_label) == (pm.id, "Existing meeting")


@pytest.mark.parametrize("status", [TaskStatus.APPROVED, TaskStatus.IN_PROGRESS])
def test_delete_is_refused_while_a_task_is_active(client, db, org, status):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    task = _add_task(db, meeting, status)

    resp = client.delete(f"{BASE}/{meeting.id}", headers=_auth(token))

    assert resp.status_code == 409
    assert resp.json()["code"] == "HAS_ACTIVE_TASKS"
    assert resp.json()["details"]["taskIds"] == [str(task.id)]
    assert db.get(Meeting, meeting.id) is not None


def test_delete_by_someone_else_or_another_org_is_refused(client, db, settings, org):
    _org, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    _, ceo_token = people["CEO"]
    meeting = _add_meeting(db, _org.id, pm.id, [employee.id])
    other_org, _, _, _ = _create_org_and_admin(db, settings)
    _, outsider_token = _create_user(db, settings, other_org.id, UserRole.PROJECT_MANAGER)

    assert client.delete(f"{BASE}/{meeting.id}", headers=_auth(ceo_token)).json()["code"] == (
        "ORGANIZER_ONLY"
    )
    assert client.delete(f"{BASE}/{meeting.id}", headers=_auth(outsider_token)).status_code == 404
    assert db.get(Meeting, meeting.id) is not None
