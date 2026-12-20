"""Notifications: EP-37 and the backend events that create them (FR-NT-01 to FR-NT-04).

Covers the list (newest first, unread count, own only), marking read, the Super Admin
(no organization, no notifications), who is told about meeting and task changes, that
the organizer is not told about their own change, and that no meeting content is in
the message or the e-mail (FR-NT-04).
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.enums import NotificationType, TaskStatus
from app.models.workflow import Notification
from app.services.email_service import EmailService
from app.services.notification_service import MESSAGES
from tests.api import test_meetings_endpoints as meetings
from tests.api import test_task_endpoints as tasks

org = meetings.org  # one organization with a user of every role
setup = tasks.setup  # a PM meeting with the EMPLOYEE invited and a suggested task
_add_meeting = meetings._add_meeting
_add_task = tasks._add_task
_auth = meetings._auth

URL = "/api/v1/notifications"
MEETINGS = "/api/v1/meetings"
TASKS = "/api/v1/tasks"


@pytest.fixture()
def emails(monkeypatch):
    """The e-mails sent, as (to, message), instead of SMTP or the log stub."""
    sent = []
    monkeypatch.setattr(
        EmailService, "send_notification", lambda self, *, to, message: sent.append((to, message))
    )
    return sent


def _add(db, user, kind=NotificationType.TASK_APPROVED, *, minutes_ago=0, read=False):
    when = datetime.now(UTC) - timedelta(minutes=minutes_ago)
    note = Notification(
        organization_id=user.organization_id,
        user_id=user.id,
        type=kind,
        message=MESSAGES[kind],
        meeting_id=None,
        created_at=when,
        read_at=when if read else None,
    )
    db.add(note)
    db.flush()
    return note


def _notes(db, user):
    db.expire_all()
    return db.scalars(select(Notification).where(Notification.user_id == user.id)).all()


def _kinds(db, user):
    return sorted(n.type.value for n in _notes(db, user))


# ---- EP-37 -----------------------------------------------------------------------------


def test_the_list_is_newest_first_with_the_unread_count(client, db, org):
    _org, people = org
    employee, token = people["EMPLOYEE"]
    old = _add(db, employee, NotificationType.MEETING_SCHEDULED, minutes_ago=60, read=True)
    new = _add(db, employee, NotificationType.TASK_APPROVED, minutes_ago=1)
    _add(db, people["EMPLOYEE_2"][0])  # someone else's

    resp = client.get(URL, headers=_auth(token))

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert [n["id"] for n in data["items"]] == [str(new.id), str(old.id)]
    assert data["unreadCount"] == 1
    assert data["items"][0]["message"] == "A task was assigned to you."
    assert data["items"][0]["readAt"] is None


def test_a_user_marks_only_their_own_notifications_read(client, db, org):
    _org, people = org
    employee, token = people["EMPLOYEE"]
    mine = _add(db, employee)
    other = _add(db, people["EMPLOYEE_2"][0])

    resp = client.post(f"{URL}/{other.id}/read", headers=_auth(token))
    assert (resp.status_code, resp.json()["code"]) == (404, "NOT_FOUND")
    resp = client.post(f"{URL}/{uuid.uuid4()}/read", headers=_auth(token))
    assert resp.status_code == 404

    resp = client.post(f"{URL}/{mine.id}/read", headers=_auth(token))
    assert resp.status_code == 204
    assert client.get(URL, headers=_auth(token)).json()["unreadCount"] == 0
    db.expire_all()
    assert db.get(Notification, other.id).read_at is None


def test_read_all_marks_every_own_notification(client, db, org):
    _org, people = org
    employee, token = people["EMPLOYEE"]
    _add(db, employee)
    _add(db, employee, NotificationType.MEETING_CHANGED)
    other = _add(db, people["EMPLOYEE_2"][0])

    resp = client.post(f"{URL}/read-all", headers=_auth(token))

    assert resp.status_code == 204
    assert all(n.read_at is not None for n in _notes(db, employee))
    assert db.get(Notification, other.id).read_at is None


def test_the_super_admin_has_no_notifications(client, org):
    _org, people = org
    _admin, token = people["SUPER_ADMIN"]

    resp = client.get(URL, headers=_auth(token))

    assert resp.status_code == 200
    assert resp.json() == {"items": [], "unreadCount": 0}


def test_the_list_needs_a_sign_in(client):
    assert client.get(URL).status_code == 401


# ---- meetings (FR-NT-01) ---------------------------------------------------------------


def test_scheduling_invites_the_participants_not_the_organizer(client, db, org, emails):
    _org, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    employee.email_notifications = True
    employee2, _ = people["EMPLOYEE_2"]  # e-mail off
    db.flush()

    resp = client.post(
        MEETINGS,
        json=meetings._body([employee.id, employee2.id], title="Secret merger"),
        headers=_auth(token),
    )

    assert resp.status_code == 201, resp.text
    meeting_id = resp.json()["id"]
    for person in (employee, employee2):
        [note] = _notes(db, person)
        assert (note.type, str(note.meeting_id)) == (NotificationType.MEETING_SCHEDULED, meeting_id)
    assert _notes(db, pm) == []
    # FR-NT-03: e-mailed only to who turned it on; FR-NT-04: no title in it.
    assert emails == [(employee.email, "You were invited to a meeting.")]
    assert "Secret merger" not in emails[0][1]


def test_an_edit_tells_added_removed_and_staying_participants(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    stays, _ = people["EMPLOYEE"]
    removed, _ = people["EMPLOYEE_2"]
    added, _ = people["HR_MANAGER"]
    meeting = _add_meeting(db, organization.id, pm.id, [stays.id, removed.id])

    resp = client.patch(
        f"{MEETINGS}/{meeting.id}",
        json={"title": "Renamed", "participantIds": [str(stays.id), str(added.id)]},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert _kinds(db, stays) == ["MEETING_CHANGED"]
    assert _kinds(db, removed) == ["MEETING_CANCELLED"]
    assert _kinds(db, added) == ["MEETING_SCHEDULED"]
    assert _notes(db, pm) == []


def test_cancelling_tells_the_participants(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    meeting = _add_meeting(db, organization.id, pm.id, [employee.id])

    resp = client.post(f"{MEETINGS}/{meeting.id}/cancel", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert _kinds(db, employee) == ["MEETING_CANCELLED"]
    assert _notes(db, pm) == []


# ---- tasks (FR-NT-01) ------------------------------------------------------------------


def test_approving_tells_the_owner_and_e_mails_them(client, db, org, setup, emails):
    _org, people = org
    _meeting, task = setup
    employee, _ = people["EMPLOYEE"]
    employee.email_notifications = True
    db.flush()

    resp = client.post(
        f"{TASKS}/{task.id}/approve", json={}, headers=_auth(people["PROJECT_MANAGER"][1])
    )

    assert resp.status_code == 200, resp.text
    [note] = _notes(db, employee)
    assert (note.type, note.meeting_id) == (NotificationType.TASK_APPROVED, task.meeting_id)
    assert emails == [(employee.email, "A task was assigned to you.")]


def test_a_rejected_suggestion_tells_nobody(client, db, org, setup):
    _org, people = org
    _meeting, task = setup

    resp = client.post(
        f"{TASKS}/{task.id}/reject",
        json={"reason": "No"},
        headers=_auth(people["PROJECT_MANAGER"][1]),
    )

    assert resp.status_code == 200, resp.text
    assert _notes(db, people["EMPLOYEE"][0]) == []


def test_batch_approval_tells_each_owner(client, db, org, setup):
    _org, people = org
    meeting, first = setup
    employee2, _ = people["EMPLOYEE_2"]
    second = _add_task(db, meeting, owner_id=employee2.id, title="Second")

    resp = client.post(
        f"{TASKS}/approve-batch",
        json={"taskIds": [str(first.id), str(second.id)]},
        headers=_auth(people["PROJECT_MANAGER"][1]),
    )

    assert resp.status_code == 200, resp.text
    assert _kinds(db, people["EMPLOYEE"][0]) == ["TASK_APPROVED"]
    assert _kinds(db, employee2) == ["TASK_APPROVED"]


def test_reassigning_tells_the_new_owner_only(client, db, org, setup):
    _org, people = org
    meeting, suggested = setup
    task = _add_task(db, meeting, status=TaskStatus.APPROVED, owner_id=suggested.owner_id)
    hr, _ = people["HR_MANAGER"]
    url = f"{TASKS}/{task.id}/reassign"
    token = people["PROJECT_MANAGER"][1]

    resp = client.post(url, json={"ownerId": str(hr.id)}, headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert _kinds(db, hr) == ["TASK_APPROVED"]
    assert _notes(db, people["EMPLOYEE"][0]) == []
    # Reassigning to the same owner again tells nobody.
    client.post(url, json={"ownerId": str(hr.id)}, headers=_auth(token))
    assert len(_notes(db, hr)) == 1


def test_a_task_added_by_hand_tells_its_owner(client, db, org, setup):
    _org, people = org
    meeting, _task = setup
    employee2, _ = people["EMPLOYEE_2"]

    resp = client.post(
        f"{MEETINGS}/{meeting.id}/tasks",
        json={"title": "Book the room", "ownerId": str(employee2.id)},
        headers=_auth(people["PROJECT_MANAGER"][1]),
    )

    assert resp.status_code == 201, resp.text
    assert _kinds(db, employee2) == ["TASK_APPROVED"]
