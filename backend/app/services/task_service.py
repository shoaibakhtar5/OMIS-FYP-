"""Task review and tracking: EP-27 to EP-34.

Human in the loop: every task the analysis suggests starts as Suggested, and only a
reviewer (the meeting's organizer or the CEO, BR-03) approves or rejects it. After
approval only the assignee moves it along SRS Table 16. Every change is written to
task_history (FR-TM-10).
"""

import uuid
from datetime import date

from sqlalchemy.orm import Session

from app.core.enums import (
    NotificationType,
    TaskAction,
    TaskOrigin,
    TaskStatus,
    UserRole,
    UserStatus,
)
from app.core.exceptions import BadRequestError, ForbiddenError, NotFoundError
from app.models.meeting import Meeting
from app.models.tenant import User
from app.models.workflow import Task, TaskHistory
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.meeting_repository import MeetingRepository
from app.repositories.task_repository import TaskRepository
from app.schemas.common import Paginated
from app.schemas.meeting import UserRef
from app.schemas.task import (
    ApproveBatchResponse,
    CreateTaskRequest,
    EditTaskRequest,
    SkippedTask,
    TaskHistoryEntry,
    TaskResponse,
)
from app.services.meeting_service import MeetingService
from app.services.notification_service import NotificationService

# SRS Table 16: the changes the assignee makes. Suggested -> Approved or Rejected is
# the reviewer's (approve and reject); Rejected is final; nothing goes back to
# Suggested.
ASSIGNEE_TRANSITIONS: dict[TaskStatus, set[TaskStatus]] = {
    TaskStatus.APPROVED: {TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED},
    TaskStatus.IN_PROGRESS: {TaskStatus.COMPLETED},
    TaskStatus.COMPLETED: {TaskStatus.IN_PROGRESS},
}

# The fields a reviewer may change, with their names in the API and the history.
_EDITABLE = {
    "title": "title",
    "description": "description",
    "owner_id": "ownerId",
    "due_date": "dueDate",
}


def can_transition(old: TaskStatus, new: TaskStatus) -> bool:
    return new in ASSIGNEE_TRANSITIONS.get(old, set())


def _plain(value: object) -> object:
    """A value as JSON for task_history."""
    if isinstance(value, uuid.UUID | date):
        return str(value)
    return getattr(value, "value", value)


class TaskService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._tasks = TaskRepository(db)
        self._meetings = MeetingRepository(db)
        self._meeting_service = MeetingService(db)
        self._audit = AuditEventRepository(db)
        self._notifications = NotificationService(db)

    # ---- helpers -----------------------------------------------------------------

    @staticmethod
    def _is_reviewer(user: User, meeting: Meeting) -> bool:
        return user.role == UserRole.CEO or meeting.organizer_id == user.id

    def _require_reviewer(self, user: User, meeting: Meeting) -> None:
        if not self._is_reviewer(user, meeting):
            raise ForbiddenError(
                "Only the meeting's organizer or the CEO can review its tasks.",
                code="NOT_REVIEWER",
            )

    def _find(self, user: User, task_id: uuid.UUID, *, lock: bool = False):
        """The task and its meeting, in the user's organization; 404 otherwise."""
        task = self._tasks.get(task_id, user.organization_id, lock=lock)
        if task is None:
            raise NotFoundError("This task does not exist.")
        meeting = self._meetings.get(task.meeting_id, user.organization_id)
        return task, meeting

    def _check_owner(self, user: User, owner_id: uuid.UUID) -> None:
        """BR-11: an owner is an active user of the organization."""
        owner = self._tasks.users({owner_id}, user.organization_id).get(owner_id)
        if owner is None or owner.status != UserStatus.ACTIVE:
            raise BadRequestError(
                "Choose an active user of your organization as the owner.",
                code="OWNER_NOT_ACTIVE",
            )

    def _owner_is_active(self, task: Task) -> bool:
        owner = self._tasks.users({task.owner_id}, task.organization_id).get(task.owner_id)
        return owner is not None and owner.status == UserStatus.ACTIVE

    def _history(self, task: Task, user: User, action: TaskAction, old: dict, new: dict) -> None:
        self._tasks.add_history(
            TaskHistory(
                organization_id=task.organization_id,
                task_id=task.id,
                user_id=user.id,
                action=action,
                old_values={k: _plain(v) for k, v in old.items()},
                new_values={k: _plain(v) for k, v in new.items()},
            )
        )

    def _apply(self, task: Task, user: User, body: EditTaskRequest) -> None:
        """Apply the fields that were sent and record them as one EDITED entry."""
        old, new = {}, {}
        for field in body.model_fields_set & set(_EDITABLE):
            value = getattr(body, field)
            if field == "title" and value is None:
                continue  # a title cannot be removed
            if field == "description" and value is None:
                value = ""
            if getattr(task, field) == value:
                continue
            old[_EDITABLE[field]] = getattr(task, field)
            new[_EDITABLE[field]] = value
            setattr(task, field, value)
        if "ownerId" in new and task.owner_id is not None:
            task.owner_needed = False
        if new:
            self._history(task, user, TaskAction.EDITED, old, new)

    def _check_edit(self, user: User, body: EditTaskRequest) -> None:
        if "owner_id" in body.model_fields_set and body.owner_id is not None:
            self._check_owner(user, body.owner_id)

    def _views(self, tasks: list[Task]) -> list[TaskResponse]:
        if not tasks:
            return []
        org_id = tasks[0].organization_id
        meetings = self._tasks.meetings({t.meeting_id for t in tasks}, org_id)
        candidate_ids = {
            uuid.UUID(str(c.get("id") if isinstance(c, dict) else c))
            for t in tasks
            for c in (t.owner_candidates or [])
        }
        owner_ids = {t.owner_id for t in tasks if t.owner_id}
        users = self._tasks.users(owner_ids | candidate_ids, org_id)
        sources = self._tasks.source_segments([t.id for t in tasks], org_id)
        views = []
        for t in tasks:
            candidates = []
            for c in t.owner_candidates or []:
                candidate = users.get(uuid.UUID(str(c.get("id") if isinstance(c, dict) else c)))
                if candidate is not None:
                    candidates.append(UserRef(id=candidate.id, name=candidate.name))
            owner = users.get(t.owner_id) if t.owner_id else None
            views.append(
                TaskResponse(
                    id=t.id,
                    org_id=t.organization_id,
                    meeting_id=t.meeting_id,
                    meeting_title=meetings[t.meeting_id].title if t.meeting_id in meetings else "",
                    title=t.title,
                    description=t.description or "",
                    owner_id=t.owner_id,
                    owner_name=owner.name if owner else None,
                    suggested_owner_id=t.suggested_owner_id,
                    owner_reason=t.owner_reason,
                    owner_candidates=candidates,
                    owner_needed=t.owner_needed,
                    due_date=t.due_date,
                    status=t.status,
                    origin=t.origin,
                    reject_reason=t.reject_reason,
                    source_segment_ids=[str(s) for s in sources[t.id]],
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
            )
        return views

    def _view(self, task: Task) -> TaskResponse:
        return self._views([task])[0]

    def _audit_review(self, user: User, task: Task, action: str) -> None:
        self._audit.append(
            org_id=user.organization_id,
            actor_id=user.id,
            action=action,
            object_type="task",
            object_id=str(task.id),
            object_label=task.title,
        )

    # ---- EP-27, EP-28: lists -------------------------------------------------------

    def _notify_owner(self, task: Task) -> None:
        """FR-NT-01: the task is now the owner's (approved, added or reassigned)."""
        self._notifications.notify(
            task.organization_id, {task.owner_id}, NotificationType.TASK_APPROVED, task.meeting_id
        )

    def meeting_tasks(self, user: User, meeting_id: uuid.UUID) -> list[TaskResponse]:
        """Viewers see approved and later tasks; reviewers also suggested and rejected."""
        meeting = self._meeting_service.find_visible(user, meeting_id)
        tasks = self._tasks.of_meeting(
            meeting.id, meeting.organization_id, all_states=self._is_reviewer(user, meeting)
        )
        return self._views(tasks)

    def review_queue(self, user: User) -> list[TaskResponse]:
        return self._views(
            self._tasks.review_queue(
                user.organization_id, user.id, sees_all=user.role == UserRole.CEO
            )
        )

    # ---- EP-29 to EP-32: the reviewer ------------------------------------------------

    def edit(self, user: User, task_id: uuid.UUID, body: EditTaskRequest) -> TaskResponse:
        task, meeting = self._find(user, task_id, lock=True)
        self._require_reviewer(user, meeting)
        if task.status != TaskStatus.SUGGESTED:
            raise BadRequestError("Only suggested tasks can be edited.", code="INVALID_STATE")
        self._check_edit(user, body)
        self._apply(task, user, body)
        self._db.commit()
        return self._view(task)

    def approve(self, user: User, task_id: uuid.UUID, body: EditTaskRequest) -> TaskResponse:
        """Approve, with the reviewer's last changes. An active owner is required (BR-11)."""
        task, meeting = self._find(user, task_id, lock=True)
        self._require_reviewer(user, meeting)
        if task.status != TaskStatus.SUGGESTED:
            raise BadRequestError(
                "Only suggested tasks can be approved.", code="INVALID_TRANSITION"
            )
        owner_id = body.owner_id if "owner_id" in body.model_fields_set else task.owner_id
        if owner_id is None:
            raise BadRequestError("Select an owner before approving.", code="OWNER_REQUIRED")
        self._check_owner(user, owner_id)
        self._apply(task, user, body)
        self._approve(task, user)
        self._db.commit()
        return self._view(task)

    def _approve(self, task: Task, user: User) -> None:
        task.status = TaskStatus.APPROVED
        task.owner_needed = False
        self._history(
            task,
            user,
            TaskAction.APPROVED,
            {"status": TaskStatus.SUGGESTED},
            {"status": TaskStatus.APPROVED, "ownerId": task.owner_id},
        )
        self._audit_review(user, task, "task_approved")
        self._notify_owner(task)

    def approve_batch(self, user: User, task_ids: list[uuid.UUID]) -> ApproveBatchResponse:
        """Approve each task that can be; the others are listed with the reason."""
        approved: list[Task] = []
        skipped: list[SkippedTask] = []
        for task_id in dict.fromkeys(task_ids):  # each id once, in the order sent
            task = self._tasks.get(task_id, user.organization_id, lock=True)
            meeting = self._meetings.get(task.meeting_id, user.organization_id) if task else None
            if (
                task is None
                or not self._is_reviewer(user, meeting)
                or task.status != TaskStatus.SUGGESTED
            ):
                reason = "Not a suggested task you can review."
            elif task.owner_id is None:
                reason = "No owner selected."
            elif not self._owner_is_active(task):
                reason = "The owner is not an active user."
            else:
                self._approve(task, user)
                approved.append(task)
                continue
            skipped.append(SkippedTask(task_id=task_id, reason=reason))
        self._db.commit()
        return ApproveBatchResponse(approved=self._views(approved), skipped=skipped)

    def reject(self, user: User, task_id: uuid.UUID, reason: str | None) -> TaskResponse:
        """Rejected is final (Table 16)."""
        task, meeting = self._find(user, task_id, lock=True)
        self._require_reviewer(user, meeting)
        if task.status != TaskStatus.SUGGESTED:
            raise BadRequestError(
                "Only suggested tasks can be rejected.", code="INVALID_TRANSITION"
            )
        task.status = TaskStatus.REJECTED
        task.reject_reason = (reason or "").strip() or None
        self._history(
            task,
            user,
            TaskAction.REJECTED,
            {"status": TaskStatus.SUGGESTED},
            {"status": TaskStatus.REJECTED, "reason": task.reject_reason},
        )
        self._audit_review(user, task, "task_rejected")
        self._db.commit()
        return self._view(task)

    def reassign(self, user: User, task_id: uuid.UUID, owner_id: uuid.UUID) -> TaskResponse:
        task, meeting = self._find(user, task_id, lock=True)
        self._require_reviewer(user, meeting)
        if task.status not in (TaskStatus.APPROVED, TaskStatus.IN_PROGRESS):
            raise BadRequestError(
                "Only approved or in-progress tasks can be reassigned.", code="INVALID_STATE"
            )
        self._check_owner(user, owner_id)
        old = task.owner_id
        task.owner_id = owner_id
        self._history(task, user, TaskAction.REASSIGNED, {"ownerId": old}, {"ownerId": owner_id})
        if owner_id != old:
            self._notify_owner(task)
        self._db.commit()
        return self._view(task)

    def create(self, user: User, meeting_id: uuid.UUID, body: CreateTaskRequest) -> TaskResponse:
        """A task added by hand is Approved at once, with origin MANUAL (EP-32)."""
        meeting = self._meeting_service.find_visible(user, meeting_id)
        self._require_reviewer(user, meeting)
        self._check_owner(user, body.owner_id)
        task = self._tasks.add(
            Task(
                organization_id=meeting.organization_id,
                meeting_id=meeting.id,
                title=body.title,
                description=body.description,
                owner_id=body.owner_id,
                due_date=body.due_date,
                status=TaskStatus.APPROVED,
                origin=TaskOrigin.MANUAL,
                created_by=user.id,
            )
        )
        self._history(
            task,
            user,
            TaskAction.CREATED,
            {},
            {"status": TaskStatus.APPROVED, "origin": TaskOrigin.MANUAL, "ownerId": body.owner_id},
        )
        self._notify_owner(task)
        self._db.commit()
        return self._view(task)

    # ---- EP-33, EP-34: the assignee -------------------------------------------------

    def mine(
        self, user: User, status: TaskStatus | None, page: int, page_size: int
    ) -> Paginated[TaskResponse]:
        rows, total = self._tasks.mine(user.organization_id, user.id, status, page, page_size)
        return Paginated(items=self._views(rows), total=total, page=page, page_size=page_size)

    def change_status(self, user: User, task_id: uuid.UUID, status: TaskStatus) -> TaskResponse:
        """Start, complete or reopen: the assignee only, along Table 16."""
        task, _meeting = self._find(user, task_id, lock=True)
        if task.owner_id != user.id:
            raise ForbiddenError(
                "Only the person the task is assigned to can change its status.",
                code="NOT_ASSIGNEE",
            )
        if not can_transition(task.status, status):
            raise BadRequestError(
                f"A task cannot move from {task.status.value} to {status.value}.",
                code="INVALID_TRANSITION",
            )
        old = task.status
        task.status = status
        self._history(task, user, TaskAction.STATUS_CHANGED, {"status": old}, {"status": status})
        self._db.commit()
        return self._view(task)

    def history(self, user: User, task_id: uuid.UUID) -> list[TaskHistoryEntry]:
        """The reviewers of the meeting and the assignee (FR-TM-10)."""
        task, meeting = self._find(user, task_id)
        if not self._is_reviewer(user, meeting) and task.owner_id != user.id:
            raise ForbiddenError("Only the reviewers and the assignee can see this history.")
        return [
            TaskHistoryEntry(
                id=str(entry.id),
                task_id=entry.task_id,
                user_id=entry.user_id,
                user_name=name,
                action=entry.action,
                old_values=entry.old_values or {},
                new_values=entry.new_values or {},
                at=entry.at,
            )
            for entry, name in self._tasks.history(task.id, user.organization_id)
        ]
