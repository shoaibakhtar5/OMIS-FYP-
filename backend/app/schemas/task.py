"""Task schemas: EP-27 to EP-34 (openapi Task, TaskHistoryEntry and requests)."""

import uuid
from datetime import date, datetime

from pydantic import Field, field_validator

from app.core.enums import TaskAction, TaskOrigin, TaskStatus
from app.schemas.common import CamelModel
from app.schemas.meeting import UserRef

# The most tasks one batch approval takes.
MAX_BATCH = 100


def _title(value: str | None) -> str | None:
    if value is None:
        return value
    value = value.strip()
    if not value:
        raise ValueError("Enter a title.")
    return value


class TaskResponse(CamelModel):
    """openapi Task."""

    id: uuid.UUID
    org_id: uuid.UUID
    meeting_id: uuid.UUID
    meeting_title: str
    title: str
    description: str
    owner_id: uuid.UUID | None
    owner_name: str | None
    suggested_owner_id: uuid.UUID | None
    owner_reason: str | None
    owner_candidates: list[UserRef]
    owner_needed: bool
    due_date: date | None
    status: TaskStatus
    origin: TaskOrigin
    reject_reason: str | None
    source_segment_ids: list[str]  # bigint ids sent as strings, like the transcript's
    created_at: datetime
    updated_at: datetime


class EditTaskRequest(CamelModel):
    """EP-29, and the changes sent with an approval (EP-30). Only the fields sent
    are changed; ownerId null removes the owner."""

    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    owner_id: uuid.UUID | None = None
    due_date: date | None = None

    _check_title = field_validator("title")(_title)


class CreateTaskRequest(CamelModel):
    """EP-32: a task the reviewer adds by hand."""

    title: str = Field(max_length=200)
    description: str = Field(default="", max_length=5000)
    owner_id: uuid.UUID
    due_date: date | None = None

    _check_title = field_validator("title")(_title)


class ApproveBatchRequest(CamelModel):
    task_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_BATCH)


class SkippedTask(CamelModel):
    task_id: uuid.UUID
    reason: str


class ApproveBatchResponse(CamelModel):
    approved: list[TaskResponse]
    skipped: list[SkippedTask]


class RejectTaskRequest(CamelModel):
    reason: str | None = Field(default=None, max_length=1000)


class ReassignTaskRequest(CamelModel):
    owner_id: uuid.UUID


class UpdateTaskStatusRequest(CamelModel):
    status: TaskStatus


class TaskHistoryEntry(CamelModel):
    """openapi TaskHistoryEntry (FR-TM-10)."""

    id: str
    task_id: uuid.UUID
    user_id: uuid.UUID | None
    user_name: str | None
    action: TaskAction
    old_values: dict
    new_values: dict
    at: datetime
