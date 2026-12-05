"""Task queries (EP-27 to EP-34). Every query filters by organization (NFR-SEC-05)."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.enums import SourceItemType, TaskStatus
from app.models.content import SourceRef
from app.models.meeting import Meeting
from app.models.tenant import User
from app.models.workflow import Task, TaskHistory

# What an assignee sees: never Suggested or Rejected tasks (BR-02).
ASSIGNED = (TaskStatus.APPROVED, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED)


class TaskRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def get(self, task_id: uuid.UUID, org_id: uuid.UUID, *, lock: bool = False) -> Task | None:
        """lock: hold the row until the commit, so two reviewers cannot both
        approve or change the same task."""
        stmt = select(Task).where(Task.id == task_id, Task.organization_id == org_id)
        if lock:
            stmt = stmt.with_for_update()
        return self._db.scalar(stmt)

    def of_meeting(self, meeting_id: uuid.UUID, org_id: uuid.UUID, *, all_states: bool):
        stmt = select(Task).where(Task.meeting_id == meeting_id, Task.organization_id == org_id)
        if not all_states:
            stmt = stmt.where(Task.status.in_(ASSIGNED))
        return list(self._db.scalars(stmt.order_by(Task.created_at, Task.id)).all())

    def review_queue(self, org_id: uuid.UUID, user_id: uuid.UUID, *, sees_all: bool):
        """Suggested tasks of meetings the user reviews: the CEO all of them, a
        manager those of meetings they organize (BR-03)."""
        stmt = (
            select(Task)
            .join(
                Meeting,
                (Meeting.id == Task.meeting_id) & (Meeting.organization_id == Task.organization_id),
            )
            .where(Task.organization_id == org_id, Task.status == TaskStatus.SUGGESTED)
        )
        if not sees_all:
            stmt = stmt.where(Meeting.organizer_id == user_id)
        return list(self._db.scalars(stmt.order_by(Task.created_at, Task.id)).all())

    def mine(
        self,
        org_id: uuid.UUID,
        user_id: uuid.UUID,
        status: TaskStatus | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Task], int]:
        """The user's own tasks; the nearest due date first, tasks without one last."""
        stmt = select(Task).where(
            Task.organization_id == org_id,
            Task.owner_id == user_id,
            Task.status.in_(ASSIGNED),
        )
        if status is not None:
            stmt = stmt.where(Task.status == status)
        total = self._db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        rows = self._db.scalars(
            stmt.order_by(Task.due_date.asc().nulls_last(), Task.created_at, Task.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(rows), total

    def meetings(self, meeting_ids: set[uuid.UUID], org_id: uuid.UUID) -> dict[uuid.UUID, Meeting]:
        if not meeting_ids:
            return {}
        rows = self._db.scalars(
            select(Meeting).where(Meeting.id.in_(meeting_ids), Meeting.organization_id == org_id)
        ).all()
        return {m.id: m for m in rows}

    def users(self, user_ids: set[uuid.UUID], org_id: uuid.UUID) -> dict[uuid.UUID, User]:
        if not user_ids:
            return {}
        rows = self._db.scalars(
            select(User).where(User.id.in_(user_ids), User.organization_id == org_id)
        ).all()
        return {u.id: u for u in rows}

    def source_segments(self, task_ids: list[uuid.UUID], org_id: uuid.UUID):
        """Transcript segments each task came from (FR-TM-16), in transcript order."""
        result: dict[uuid.UUID, list[int]] = {t: [] for t in task_ids}
        if not task_ids:
            return result
        rows = self._db.execute(
            select(SourceRef.item_id, SourceRef.segment_id)
            .where(
                SourceRef.organization_id == org_id,
                SourceRef.item_type == SourceItemType.TASK,
                SourceRef.item_id.in_(task_ids),
            )
            .order_by(SourceRef.segment_id)
        ).all()
        for task_id, segment_id in rows:
            result[task_id].append(segment_id)
        return result

    def history(self, task_id: uuid.UUID, org_id: uuid.UUID) -> list[tuple[TaskHistory, str]]:
        rows = self._db.execute(
            select(TaskHistory, User.name)
            .outerjoin(
                User,
                (User.id == TaskHistory.user_id)
                & (User.organization_id == TaskHistory.organization_id),
            )
            .where(TaskHistory.task_id == task_id, TaskHistory.organization_id == org_id)
            .order_by(TaskHistory.at, TaskHistory.id)
        ).all()
        return [(row[0], row[1]) for row in rows]

    def add(self, task: Task) -> Task:
        self._db.add(task)
        self._db.flush()
        return task

    def add_history(self, entry: TaskHistory) -> None:
        self._db.add(entry)
