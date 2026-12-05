"""Tasks: EP-27 to EP-34 (SRS Table 16, BR-02, BR-03, BR-11, FR-TM-10, FR-TM-16).

Covers who reviews (the meeting's organizer or the CEO), the allowed status changes,
that suggested tasks never reach the assignee, the history of every change and the
organization filter. The analysis is not built yet (plan Step 4), so the tests add
suggested tasks to the database directly.
"""

import uuid

import pytest
from sqlalchemy import select

from app.core.enums import (
    SourceItemType,
    TaskAction,
    TaskOrigin,
    TaskStatus,
    UserRole,
    UserStatus,
)
from app.models.content import SourceRef, TranscriptSegment
from app.models.workflow import AuditEvent, Task, TaskHistory
from app.services.task_service import ASSIGNEE_TRANSITIONS, can_transition
from tests.api import test_meetings_endpoints as meetings
from tests.conftest import _create_org_and_admin, _create_user

org = meetings.org  # one organization with a user of every role
_add_meeting = meetings._add_meeting
_auth = meetings._auth

TASKS = "/api/v1/tasks"


@pytest.fixture()
def setup(db, org):
    """A meeting organized by the PM, with the EMPLOYEE invited, and a suggested task
    whose suggested owner is the EMPLOYEE."""
    organization, people = org
    pm, _ = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, organization.id, pm.id, [employee.id], title="Sprint review")
    task = _add_task(db, meeting, owner_id=employee.id)
    return meeting, task


def _add_task(db, meeting, *, status=TaskStatus.SUGGESTED, owner_id=None, title="Send report"):
    task = Task(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        title=title,
        description="",
        owner_id=owner_id,
        suggested_owner_id=owner_id,
        status=status,
        origin=TaskOrigin.SYSTEM,
    )
    db.add(task)
    db.flush()
    return task


def _token(people, role):
    return people[role][1]


def _history(db, task):
    db.expire_all()
    return db.scalars(
        select(TaskHistory).where(TaskHistory.task_id == task.id).order_by(TaskHistory.id)
    ).all()


# ---- Table 16 ------------------------------------------------------------------------


def test_the_assignee_moves_a_task_only_along_table_16():
    allowed = {(old, new) for old, news in ASSIGNEE_TRANSITIONS.items() for new in news}
    assert allowed == {
        (TaskStatus.APPROVED, TaskStatus.IN_PROGRESS),
        (TaskStatus.APPROVED, TaskStatus.COMPLETED),
        (TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED),
        (TaskStatus.COMPLETED, TaskStatus.IN_PROGRESS),
    }
    for old in TaskStatus:
        assert not can_transition(old, TaskStatus.SUGGESTED)  # nothing goes back
        assert not can_transition(TaskStatus.REJECTED, old)  # rejected is final


# ---- EP-27, EP-28 ----------------------------------------------------------------------


def test_meeting_tasks_show_suggested_ones_only_to_reviewers(client, db, org, setup):
    _org, people = org
    meeting, _suggested = setup
    _add_task(db, meeting, status=TaskStatus.APPROVED, owner_id=people["EMPLOYEE"][0].id)
    url = f"/api/v1/meetings/{meeting.id}/tasks"

    for role, count in (("PROJECT_MANAGER", 2), ("CEO", 2), ("EMPLOYEE", 1)):
        resp = client.get(url, headers=_auth(_token(people, role)))
        assert (resp.status_code, len(resp.json())) == (200, count), role
    data = client.get(url, headers=_auth(_token(people, "EMPLOYEE"))).json()[0]
    assert (data["status"], data["meetingTitle"], data["ownerName"]) == (
        "APPROVED",
        "Sprint review",
        people["EMPLOYEE"][0].name,
    )

    resp = client.get(url, headers=_auth(_token(people, "EMPLOYEE_2")))  # not invited
    assert (resp.status_code, resp.json()["code"]) == (403, "NO_ACCESS")
    resp = client.get(url, headers=_auth(_token(people, "SUPER_ADMIN")))
    assert resp.status_code == 403


def test_the_review_queue_holds_the_meetings_the_user_reviews(client, db, org, setup):
    organization, people = org
    meeting, task = setup
    marketing, _ = people["MARKETING_MANAGER"]
    other_meeting = _add_meeting(db, organization.id, marketing.id, [], title="Campaign")
    other_task = _add_task(db, other_meeting)
    _add_task(db, meeting, status=TaskStatus.APPROVED, owner_id=marketing.id)

    def queue(role):
        resp = client.get(f"{TASKS}/review-queue", headers=_auth(_token(people, role)))
        assert resp.status_code == 200, resp.text
        return {item["id"] for item in resp.json()}

    assert queue("PROJECT_MANAGER") == {str(task.id)}
    assert queue("MARKETING_MANAGER") == {str(other_task.id)}
    assert queue("CEO") == {str(task.id), str(other_task.id)}  # the CEO reviews every meeting
    assert queue("HR_MANAGER") == set()
    resp = client.get(f"{TASKS}/review-queue", headers=_auth(_token(people, "EMPLOYEE")))
    assert resp.status_code == 403


# ---- EP-29, EP-30, EP-31 ----------------------------------------------------------------


def test_editing_a_suggested_task_is_recorded(client, db, org, setup):
    _org, people = org
    _meeting, task = setup
    pm, token = people["PROJECT_MANAGER"]

    resp = client.patch(
        f"{TASKS}/{task.id}",
        json={"title": "  Send the final report ", "dueDate": "2027-01-15", "ownerId": None},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert (data["title"], data["dueDate"], data["ownerId"], data["status"]) == (
        "Send the final report",
        "2027-01-15",
        None,
        "SUGGESTED",
    )
    [entry] = _history(db, task)
    assert (entry.action, entry.user_id) == (TaskAction.EDITED, pm.id)
    assert entry.old_values == {
        "title": "Send report",
        "dueDate": None,
        "ownerId": str(people["EMPLOYEE"][0].id),
    }
    assert entry.new_values["dueDate"] == "2027-01-15"

    resp = client.patch(f"{TASKS}/{task.id}", json={"title": "   "}, headers=_auth(token))
    assert resp.status_code == 422


def test_approval_needs_a_reviewer_and_an_active_owner(client, db, org, setup, settings):
    organization, people = org
    _meeting, task = setup
    token = _token(people, "PROJECT_MANAGER")
    task.owner_id = None
    db.flush()
    inactive, _ = _create_user(
        db, settings, organization.id, UserRole.EMPLOYEE, status=UserStatus.DEACTIVATED
    )
    url = f"{TASKS}/{task.id}/approve"

    resp = client.post(url, json={}, headers=_auth(_token(people, "MARKETING_MANAGER")))
    assert (resp.status_code, resp.json()["code"]) == (403, "NOT_REVIEWER")
    resp = client.post(url, json={}, headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "OWNER_REQUIRED")
    resp = client.post(url, json={"ownerId": str(inactive.id)}, headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "OWNER_NOT_ACTIVE")
    db.expire_all()
    assert db.get(Task, task.id).owner_id is None  # nothing was changed

    employee, _ = people["EMPLOYEE"]
    resp = client.post(url, json={"ownerId": str(employee.id)}, headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert (resp.json()["status"], resp.json()["ownerId"]) == ("APPROVED", str(employee.id))
    assert [e.action for e in _history(db, task)] == [TaskAction.EDITED, TaskAction.APPROVED]
    assert db.scalar(select(AuditEvent).where(AuditEvent.object_id == str(task.id))).action == (
        "task_approved"
    )
    # Approved once: approving or editing again is refused.
    resp = client.post(url, json={}, headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_TRANSITION")
    resp = client.patch(f"{TASKS}/{task.id}", json={"title": "New"}, headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")


def test_rejected_is_final(client, db, org, setup):
    _org, people = org
    _meeting, task = setup
    token = _token(people, "CEO")  # the CEO reviews any meeting

    resp = client.post(
        f"{TASKS}/{task.id}/reject", json={"reason": " Not discussed "}, headers=_auth(token)
    )

    assert resp.status_code == 200, resp.text
    assert (resp.json()["status"], resp.json()["rejectReason"]) == ("REJECTED", "Not discussed")
    resp = client.post(f"{TASKS}/{task.id}/approve", json={}, headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_TRANSITION")
    resp = client.post(
        f"{TASKS}/{task.id}/status",
        json={"status": "IN_PROGRESS"},
        headers=_auth(_token(people, "EMPLOYEE")),
    )
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_TRANSITION")


def test_batch_approval_skips_what_it_cannot_approve(client, db, org, setup):
    _org, people = org
    meeting, ready = setup
    no_owner = _add_task(db, meeting, title="No owner")
    approved = _add_task(db, meeting, status=TaskStatus.APPROVED, owner_id=ready.owner_id)
    unknown = uuid.uuid4()

    resp = client.post(
        f"{TASKS}/approve-batch",
        json={"taskIds": [str(ready.id), str(no_owner.id), str(approved.id), str(unknown)]},
        headers=_auth(_token(people, "PROJECT_MANAGER")),
    )

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert [t["id"] for t in data["approved"]] == [str(ready.id)]
    assert {s["taskId"]: s["reason"] for s in data["skipped"]} == {
        str(no_owner.id): "No owner selected.",
        str(approved.id): "Not a suggested task you can review.",
        str(unknown): "Not a suggested task you can review.",
    }


def test_reassign_only_approved_or_in_progress_tasks(client, db, org, setup):
    _org, people = org
    meeting, suggested = setup
    task = _add_task(db, meeting, status=TaskStatus.IN_PROGRESS, owner_id=suggested.owner_id)
    hr, hr_token = people["HR_MANAGER"]
    token = _token(people, "PROJECT_MANAGER")

    resp = client.post(
        f"{TASKS}/{task.id}/reassign", json={"ownerId": str(hr.id)}, headers=_auth(token)
    )

    assert (resp.status_code, resp.json()["ownerId"]) == (200, str(hr.id))
    mine = client.get(f"{TASKS}/mine", headers=_auth(hr_token)).json()
    assert [t["id"] for t in mine["items"]] == [str(task.id)]
    resp = client.post(
        f"{TASKS}/{suggested.id}/reassign", json={"ownerId": str(hr.id)}, headers=_auth(token)
    )
    assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_STATE")


# ---- EP-32 -----------------------------------------------------------------------------


def test_a_task_added_by_hand_is_approved_at_once(client, db, org, setup):
    _org, people = org
    meeting, _task = setup
    employee, _ = people["EMPLOYEE"]
    url = f"/api/v1/meetings/{meeting.id}/tasks"
    body = {"title": "Book the room", "ownerId": str(employee.id)}

    resp = client.post(url, json=body, headers=_auth(_token(people, "PROJECT_MANAGER")))

    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert (data["status"], data["origin"], data["description"]) == ("APPROVED", "MANUAL", "")
    created = db.get(Task, uuid.UUID(data["id"]))
    assert [e.action for e in _history(db, created)] == [TaskAction.CREATED]

    resp = client.post(url, json=body, headers=_auth(_token(people, "EMPLOYEE")))
    assert resp.status_code == 403  # not a manager role
    resp = client.post(url, json=body, headers=_auth(_token(people, "CEO")))
    assert resp.status_code == 201  # the CEO reviews every meeting


# ---- EP-33, EP-34 ----------------------------------------------------------------------


def test_my_tasks_never_show_suggested_or_rejected_tasks(client, db, org, setup):
    _org, people = org
    meeting, _suggested = setup  # suggested, owned by the employee
    employee, token = people["EMPLOYEE"]
    _add_task(db, meeting, status=TaskStatus.REJECTED, owner_id=employee.id)
    done = _add_task(db, meeting, status=TaskStatus.COMPLETED, owner_id=employee.id)
    open_task = _add_task(db, meeting, status=TaskStatus.APPROVED, owner_id=employee.id)

    data = client.get(f"{TASKS}/mine", headers=_auth(token)).json()
    assert data["total"] == 2
    assert {t["id"] for t in data["items"]} == {str(done.id), str(open_task.id)}
    data = client.get(f"{TASKS}/mine?status=COMPLETED", headers=_auth(token)).json()
    assert [t["id"] for t in data["items"]] == [str(done.id)]
    data = client.get(f"{TASKS}/mine?status=SUGGESTED", headers=_auth(token)).json()
    assert data["items"] == []
    resp = client.get(f"{TASKS}/mine", headers=_auth(_token(people, "SUPER_ADMIN")))
    assert resp.status_code == 403


def test_only_the_assignee_starts_completes_and_reopens(client, db, org, setup):
    _org, people = org
    meeting, _suggested = setup
    employee, token = people["EMPLOYEE"]
    task = _add_task(db, meeting, status=TaskStatus.APPROVED, owner_id=employee.id)
    url = f"{TASKS}/{task.id}/status"

    for role in ("PROJECT_MANAGER", "EMPLOYEE_2"):  # the reviewer is not the assignee
        resp = client.post(url, json={"status": "IN_PROGRESS"}, headers=_auth(_token(people, role)))
        assert (resp.status_code, resp.json()["code"]) == (403, "NOT_ASSIGNEE"), role
    for status in ("IN_PROGRESS", "COMPLETED", "IN_PROGRESS"):  # start, complete, reopen
        resp = client.post(url, json={"status": status}, headers=_auth(token))
        assert (resp.status_code, resp.json()["status"]) == (200, status)
    for status in ("SUGGESTED", "APPROVED", "REJECTED", "IN_PROGRESS"):
        resp = client.post(url, json={"status": status}, headers=_auth(token))
        assert (resp.status_code, resp.json()["code"]) == (400, "INVALID_TRANSITION"), status

    history = client.get(f"{TASKS}/{task.id}/history", headers=_auth(token)).json()
    assert [(h["action"], h["oldValues"], h["newValues"]) for h in history] == [
        ("STATUS_CHANGED", {"status": "APPROVED"}, {"status": "IN_PROGRESS"}),
        ("STATUS_CHANGED", {"status": "IN_PROGRESS"}, {"status": "COMPLETED"}),
        ("STATUS_CHANGED", {"status": "COMPLETED"}, {"status": "IN_PROGRESS"}),
    ]
    assert history[0]["userName"] == employee.name


def test_task_history_is_for_the_reviewers_and_the_assignee(client, org, setup):
    _org, people = org
    _meeting, task = setup  # owned by the employee
    url = f"{TASKS}/{task.id}/history"
    for role, code in (("PROJECT_MANAGER", 200), ("CEO", 200), ("EMPLOYEE", 200)):
        assert client.get(url, headers=_auth(_token(people, role))).status_code == code, role
    for role in ("EMPLOYEE_2", "MARKETING_MANAGER"):
        assert client.get(url, headers=_auth(_token(people, role))).status_code == 403, role


def test_tasks_show_the_segments_they_came_from(client, db, org, setup):
    organization, people = org
    meeting, task = setup
    segments = []
    for seq in (1, 2):
        segment = TranscriptSegment(
            organization_id=organization.id,
            meeting_id=meeting.id,
            seq=seq,
            start_ms=seq * 1000,
            end_ms=seq * 1000 + 500,
            text="Please send the report.",
            language="en",
            is_overlap=False,
        )
        db.add(segment)
        db.flush()
        segments.append(segment)
        db.add(
            SourceRef(
                organization_id=organization.id,
                item_type=SourceItemType.TASK,
                item_id=task.id,
                segment_id=segment.id,
            )
        )
    db.flush()

    resp = client.get(f"{TASKS}/review-queue", headers=_auth(_token(people, "PROJECT_MANAGER")))

    assert resp.json()[0]["sourceSegmentIds"] == [str(s.id) for s in segments]


# ---- organization filter (NFR-SEC-05) ----------------------------------------------------


def test_another_organizations_tasks_are_not_found(client, db, settings, setup):
    _meeting, task = setup
    _other_org, _ceo, other_ceo_token, _ = _create_org_and_admin(db, settings)
    headers = _auth(other_ceo_token)

    for method, path, body in (
        ("patch", f"{TASKS}/{task.id}", {"title": "x"}),
        ("post", f"{TASKS}/{task.id}/approve", {}),
        ("post", f"{TASKS}/{task.id}/reject", {}),
        ("post", f"{TASKS}/{task.id}/status", {"status": "IN_PROGRESS"}),
        ("get", f"{TASKS}/{task.id}/history", None),
    ):
        resp = client.request(method, path, json=body, headers=headers)
        assert resp.status_code == 404, path
    assert client.get(f"{TASKS}/review-queue", headers=headers).json() == []
    resp = client.post(
        f"{TASKS}/approve-batch", json={"taskIds": [str(task.id)]}, headers=headers
    ).json()
    assert (resp["approved"], len(resp["skipped"])) == ([], 1)
