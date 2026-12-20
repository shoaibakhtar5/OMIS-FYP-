"""Dashboard schemas: EP-35 (SRS Table 17, openapi Dashboard).

One model per role; `kind` tells the frontend which one it is.
"""

import uuid
from datetime import date, datetime
from typing import Literal

from app.core.enums import MeetingStatus, ProcessingStatus, TaskStatus
from app.schemas.common import CamelModel
from app.schemas.meeting import UserRef


class MeetingSummary(CamelModel):
    id: uuid.UUID
    title: str
    scheduled_start: datetime
    status: MeetingStatus
    processing_status: ProcessingStatus | None


class MeetingWithSummary(MeetingSummary):
    summary: str | None


class TaskSummary(CamelModel):
    id: uuid.UUID
    title: str
    meeting_id: uuid.UUID
    meeting_title: str
    status: TaskStatus
    due_date: date | None
    overdue: bool


class TaskWithOwner(TaskSummary):
    owner: UserRef


class DashboardDecision(CamelModel):
    id: uuid.UUID
    statement: str
    meeting_id: uuid.UUID
    meeting_title: str
    date: datetime


class DashboardRisk(CamelModel):
    id: uuid.UUID
    description: str
    raised_by: str | None
    meeting_id: uuid.UUID
    meeting_title: str


class AssigneeCount(CamelModel):
    user: UserRef
    count: int


class DepartmentParticipation(CamelModel):
    """Aggregate by department only, never individuals (BR-08)."""

    department: str
    meetings_held: int
    average_participants: float
    speaking_share: float


class CeoDashboard(CamelModel):
    kind: Literal["CEO"] = "CEO"
    latest_meetings: list[MeetingWithSummary]
    decisions: list[DashboardDecision]
    open_risks: list[DashboardRisk]
    # Keys are the task statuses as they are (SUGGESTED, APPROVED, ...), not camelCase.
    tasks_by_status: dict[str, int]
    review_overdue: int


class PmDashboard(CamelModel):
    kind: Literal["PROJECT_MANAGER"] = "PROJECT_MANAGER"
    review_queue_count: int
    open_tasks: list[TaskSummary]
    overdue_tasks: list[TaskSummary]
    open_tasks_per_assignee: list[AssigneeCount]
    recent_meetings: list[MeetingSummary]


class EmployeeDashboard(CamelModel):
    kind: Literal["EMPLOYEE"] = "EMPLOYEE"
    open_tasks: list[TaskSummary]
    overdue_tasks: list[TaskSummary]
    upcoming_meetings: list[MeetingSummary]
    recent_meetings: list[MeetingSummary]


class HrDashboard(CamelModel):
    kind: Literal["HR_MANAGER"] = "HR_MANAGER"
    own_meetings: list[MeetingSummary]
    own_meeting_tasks: list[TaskSummary]
    participation_by_department: list[DepartmentParticipation]


class MarketingDashboard(CamelModel):
    kind: Literal["MARKETING_MANAGER"] = "MARKETING_MANAGER"
    own_meetings: list[MeetingSummary]
    own_meeting_tasks: list[TaskSummary]
    department_open_tasks: list[TaskWithOwner]


Dashboard = CeoDashboard | PmDashboard | EmployeeDashboard | HrDashboard | MarketingDashboard
