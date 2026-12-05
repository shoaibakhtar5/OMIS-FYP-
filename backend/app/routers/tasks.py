"""Task router: EP-27 to EP-34 (task review and tracking, SRS Table 16).

Reviewing (EP-28 to EP-32) is for the manager roles; whether the user reviews this
meeting (its organizer or the CEO) is checked in the service. Everyone in the
organization except the platform Super Admin reads tasks (BR-07).
"""

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access, require_role
from app.core.database import get_db
from app.core.enums import TaskStatus
from app.models.tenant import User
from app.routers.meetings import MANAGER_ROLES
from app.schemas.common import Paginated
from app.schemas.task import (
    ApproveBatchRequest,
    ApproveBatchResponse,
    CreateTaskRequest,
    EditTaskRequest,
    ReassignTaskRequest,
    RejectTaskRequest,
    TaskHistoryEntry,
    TaskResponse,
    UpdateTaskStatusRequest,
)
from app.services.task_service import TaskService

meeting_tasks_router = APIRouter(prefix="/meetings", tags=["EP-27, EP-32 – Meeting tasks"])
router = APIRouter(prefix="/tasks", tags=["EP-28 to EP-34 – Tasks"])


@meeting_tasks_router.get(
    "/{meeting_id}/tasks",
    response_model=list[TaskResponse],
    summary="EP-27 – Tasks of a meeting (suggested and rejected only for reviewers)",
)
def list_meeting_tasks(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    return TaskService(db).meeting_tasks(current_user, meeting_id)


@meeting_tasks_router.post(
    "/{meeting_id}/tasks",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED,
    summary="EP-32 – Add a task by hand (Approved, origin MANUAL)",
)
def add_manual_task(
    meeting_id: uuid.UUID,
    body: CreateTaskRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return TaskService(db).create(current_user, meeting_id, body)


@router.get(
    "/review-queue",
    response_model=list[TaskResponse],
    summary="EP-28 – Suggested tasks the user may review (BR-03)",
)
def review_queue(
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    return TaskService(db).review_queue(current_user)


@router.get(
    "/mine",
    response_model=Paginated[TaskResponse],
    summary="EP-33 – Own approved, in-progress and completed tasks (BR-02)",
)
def my_tasks(
    task_status: TaskStatus | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100, alias="pageSize"),
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
) -> Paginated[TaskResponse]:
    return TaskService(db).mine(current_user, task_status, page, page_size)


@router.post(
    "/approve-batch",
    response_model=ApproveBatchResponse,
    summary="EP-30 – Approve several tasks; the others are listed with the reason",
)
def approve_batch(
    body: ApproveBatchRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> ApproveBatchResponse:
    return TaskService(db).approve_batch(current_user, body.task_ids)


@router.patch(
    "/{task_id}",
    response_model=TaskResponse,
    summary="EP-29 – Edit a suggested task",
)
def edit_task(
    task_id: uuid.UUID,
    body: EditTaskRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return TaskService(db).edit(current_user, task_id, body)


@router.post(
    "/{task_id}/approve",
    response_model=TaskResponse,
    summary="EP-30 – Approve a task; an active owner is required (BR-11)",
)
def approve_task(
    task_id: uuid.UUID,
    body: EditTaskRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return TaskService(db).approve(current_user, task_id, body)


@router.post(
    "/{task_id}/reject",
    response_model=TaskResponse,
    summary="EP-31 – Reject a task (final)",
)
def reject_task(
    task_id: uuid.UUID,
    body: RejectTaskRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return TaskService(db).reject(current_user, task_id, body.reason)


@router.post(
    "/{task_id}/reassign",
    response_model=TaskResponse,
    summary="EP-31 – Change the owner of an approved or in-progress task",
)
def reassign_task(
    task_id: uuid.UUID,
    body: ReassignTaskRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return TaskService(db).reassign(current_user, task_id, body.owner_id)


@router.post(
    "/{task_id}/status",
    response_model=TaskResponse,
    summary="EP-33 – Start, complete or reopen a task (the assignee, Table 16)",
)
def update_task_status(
    task_id: uuid.UUID,
    body: UpdateTaskStatusRequest,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return TaskService(db).change_status(current_user, task_id, body.status)


@router.get(
    "/{task_id}/history",
    response_model=list[TaskHistoryEntry],
    summary="EP-34 – History of a task (the reviewers and the assignee)",
)
def task_history(
    task_id: uuid.UUID,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
) -> list[TaskHistoryEntry]:
    return TaskService(db).history(current_user, task_id)
