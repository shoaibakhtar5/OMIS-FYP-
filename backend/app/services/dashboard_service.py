"""Role dashboards: EP-35 (SRS 4.6, Table 17, FR-DB-01 to FR-DB-11).

Each role gets its own set of widgets. Every widget holds only records the user may
see (FR-DB-05): the CEO sees the whole organization, everyone else the meetings they
organize or are invited to (SRS Table 15). The HR Manager's participation figures
are totals per department, never per person (BR-08). The platform Super Admin has
no dashboard; the router refuses the role (BR-07).

`days` (7, 30 or 90) limits the time-based widgets: meeting lists, decisions and
participation (FR-DB-11). Open tasks and open risks are not limited: they stay open
until someone handles them.

The CEO's decision filter (`from`, `to`) accepts a date or time with or without a
time zone. One without a zone is read in the organization's time zone (Asia/Karachi
by default), like the dates people see on screen.
"""

import uuid
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import MeetingStatus, RecordingSource, TaskStatus, UserRole
from app.core.exceptions import BadRequestError
from app.models.content import AnalysisResult, Decision, Risk, TranscriptSegment
from app.models.meeting import Meeting, MeetingParticipant, Recording
from app.models.tenant import Organization, User
from app.models.workflow import Task
from app.schemas.dashboard import (
    AssigneeCount,
    CeoDashboard,
    Dashboard,
    DashboardDecision,
    DashboardRisk,
    DepartmentParticipation,
    EmployeeDashboard,
    HrDashboard,
    MarketingDashboard,
    MeetingSummary,
    MeetingWithSummary,
    PmDashboard,
    TaskSummary,
    TaskWithOwner,
)
from app.schemas.meeting import UserRef
from app.services.analysis_service import AnalysisService

OPEN = (TaskStatus.APPROVED, TaskStatus.IN_PROGRESS)
UPCOMING = (MeetingStatus.SCHEDULED, MeetingStatus.IN_PROGRESS)
RECENT = 5  # meetings shown in the "latest" and "recent" lists
REVIEW_OVERDUE_DAYS = 7  # FR-TM-14
NO_DEPARTMENT = "No department"
# BR-08: figures of a very small department would point to one person, so departments
# with fewer members are shown together, and left out if even that group is too small.
MIN_DEPARTMENT_SIZE = 3
OTHER_DEPARTMENTS = "Other departments"


class DashboardService:
    def __init__(self, db: Session, settings: Settings, *, now=lambda: datetime.now(UTC)) -> None:
        self._db = db
        self._settings = settings
        self._now = now

    # ---- entry point ------------------------------------------------------------------

    def get(
        self,
        user: User,
        *,
        days: int = 30,
        widget: str | None = None,
        start_from: datetime | None = None,
        start_to: datetime | None = None,
    ) -> dict:
        """The user's dashboard as JSON. With `widget`, only `kind` and that widget,
        so each widget can load and fail on its own (FR-DB-07)."""
        self._today = self._now()
        self._since = self._today - timedelta(days=days)
        start_from, start_to = self._with_zone(user, start_from, start_to)
        builders = {
            UserRole.CEO: lambda: self._ceo(user, start_from, start_to),
            UserRole.PROJECT_MANAGER: lambda: self._project_manager(user),
            UserRole.EMPLOYEE: lambda: self._employee(user),
            UserRole.HR_MANAGER: lambda: self._hr_manager(user),
            UserRole.MARKETING_MANAGER: lambda: self._marketing_manager(user),
        }
        dashboard: Dashboard = builders[user.role]()
        data = dashboard.model_dump(by_alias=True, mode="json")
        if widget is None:
            return data
        if widget == "kind" or widget not in data:
            raise BadRequestError("This widget is not on your dashboard.", code="UNKNOWN_WIDGET")
        return {"kind": data["kind"], widget: data[widget]}

    def _with_zone(self, user: User, *values: datetime | None) -> list[datetime | None]:
        """Give a date or time without a zone the organization's time zone, so it can be
        compared with the stored times (which all have one)."""
        if all(v is None or v.tzinfo is not None for v in values):
            return list(values)
        org = self._db.get(Organization, user.organization_id)
        zone = ZoneInfo(org.time_zone)
        return [v.replace(tzinfo=zone) if v and v.tzinfo is None else v for v in values]

    # ---- one builder per role (Table 17) ----------------------------------------------

    def _ceo(self, user: User, start_from: datetime | None, start_to: datetime | None):
        org = user.organization_id
        meetings = self._visible_meetings(user)
        ended = [m for m in meetings if m.status == MeetingStatus.ENDED]
        latest = [m for m in ended if self._in_period(m)][:RECENT]
        summaries = self._analysis_summaries([m.id for m in latest], org)

        first = start_from or self._since
        decided = [
            m
            for m in ended
            if m.scheduled_start >= first and (start_to is None or m.scheduled_start < start_to)
        ]
        counts = dict(
            self._db.execute(
                select(Task.status, func.count())
                .where(Task.organization_id == org)
                .group_by(Task.status)
            ).all()
        )
        review_overdue = self._db.scalar(
            select(func.count()).where(
                Task.organization_id == org,
                Task.status == TaskStatus.SUGGESTED,
                Task.created_at < self._today - timedelta(days=REVIEW_OVERDUE_DAYS),
            )
        )
        recordings = self._recordings(latest, org)
        return CeoDashboard(
            latest_meetings=[
                MeetingWithSummary(
                    **self._summary(m, recordings).model_dump(), summary=summaries.get(m.id)
                )
                for m in latest
            ],
            decisions=self._decisions(decided, org),
            open_risks=self._risks(ended, org),
            tasks_by_status={s.value: counts.get(s, 0) for s in TaskStatus},
            review_overdue=review_overdue or 0,
        )

    def _project_manager(self, user: User):
        org = user.organization_id
        meetings = self._visible_meetings(user)
        team_open = self._tasks(
            Task.meeting_id.in_([m.id for m in meetings]), Task.status.in_(OPEN), org=org
        )
        organized = [m.id for m in meetings if m.organizer_id == user.id]
        review_count = self._db.scalar(
            select(func.count()).where(
                Task.organization_id == org,
                Task.status == TaskStatus.SUGGESTED,
                Task.meeting_id.in_(organized),
            )
        )
        per_owner = Counter(t.owner_id for t in team_open if t.owner_id)
        names = self._user_names(set(per_owner), org)
        recent = [m for m in meetings if m.status == MeetingStatus.ENDED and self._in_period(m)]
        return PmDashboard(
            review_queue_count=review_count or 0,
            open_tasks=self._task_summaries(team_open, org),
            overdue_tasks=self._task_summaries([t for t in team_open if self._overdue(t)], org),
            open_tasks_per_assignee=[
                AssigneeCount(user=UserRef(id=uid, name=names.get(uid, str(uid))), count=n)
                for uid, n in per_owner.most_common()
            ],
            recent_meetings=self._summaries(recent[:RECENT], org),
        )

    def _employee(self, user: User):
        org = user.organization_id
        meetings = self._visible_meetings(user)
        own_open = self._tasks(Task.owner_id == user.id, Task.status.in_(OPEN), org=org)
        upcoming = sorted(
            (m for m in meetings if m.status in UPCOMING), key=lambda m: m.scheduled_start
        )
        ended = [m for m in meetings if m.status == MeetingStatus.ENDED and self._in_period(m)]
        attended = self._attended(user, ended, org)
        return EmployeeDashboard(
            open_tasks=self._task_summaries(own_open, org),
            overdue_tasks=self._task_summaries([t for t in own_open if self._overdue(t)], org),
            upcoming_meetings=self._summaries(upcoming, org),
            recent_meetings=self._summaries([m for m in ended if m.id in attended][:RECENT], org),
        )

    def _hr_manager(self, user: User):
        org = user.organization_id
        own, own_tasks = self._own_meetings_and_tasks(user)
        return HrDashboard(
            own_meetings=self._summaries(own, org),
            own_meeting_tasks=self._task_summaries(own_tasks, org),
            participation_by_department=self._participation(org),
        )

    def _marketing_manager(self, user: User):
        org = user.organization_id
        own, own_tasks = self._own_meetings_and_tasks(user)
        department_tasks: list[Task] = []
        if user.department:
            colleagues = select(User.id).where(
                User.organization_id == org, User.department == user.department
            )
            department_tasks = self._tasks(
                Task.owner_id.in_(colleagues), Task.status.in_(OPEN), org=org
            )
        names = self._user_names({t.owner_id for t in department_tasks}, org)
        return MarketingDashboard(
            own_meetings=self._summaries(own, org),
            own_meeting_tasks=self._task_summaries(own_tasks, org),
            department_open_tasks=[
                TaskWithOwner(
                    **summary.model_dump(),
                    owner=UserRef(id=t.owner_id, name=names.get(t.owner_id, "")),
                )
                for t, summary in zip(
                    department_tasks, self._task_summaries(department_tasks, org), strict=True
                )
            ],
        )

    # ---- meetings -----------------------------------------------------------------------

    def _visible_meetings(self, user: User) -> list[Meeting]:
        """Newest first. The CEO sees every meeting; others those they organize or are
        invited to (SRS Table 15, FR-DB-05)."""
        stmt = select(Meeting).where(Meeting.organization_id == user.organization_id)
        if user.role != UserRole.CEO:
            invited = exists().where(
                MeetingParticipant.meeting_id == Meeting.id,
                MeetingParticipant.organization_id == Meeting.organization_id,
                MeetingParticipant.user_id == user.id,
            )
            stmt = stmt.where(or_(Meeting.organizer_id == user.id, invited))
        return list(self._db.scalars(stmt.order_by(Meeting.scheduled_start.desc())).all())

    def _in_period(self, meeting: Meeting) -> bool:
        return meeting.scheduled_start >= self._since

    def _own_meetings_and_tasks(self, user: User) -> tuple[list[Meeting], list[Task]]:
        """HR and Marketing: meetings the user organized in the period, and the tasks
        of all their meetings that someone approved (not suggested or rejected)."""
        organized = [m for m in self._visible_meetings(user) if m.organizer_id == user.id]
        tasks = self._tasks(
            Task.meeting_id.in_([m.id for m in organized]),
            Task.status.not_in((TaskStatus.SUGGESTED, TaskStatus.REJECTED)),
            org=user.organization_id,
        )
        return [m for m in organized if self._in_period(m)], tasks

    def _recordings(self, meetings: list[Meeting], org: uuid.UUID) -> dict[uuid.UUID, Recording]:
        """The newest recording of each meeting."""
        if not meetings:
            return {}
        rows = self._db.scalars(
            select(Recording)
            .where(
                Recording.meeting_id.in_([m.id for m in meetings]),
                Recording.organization_id == org,
            )
            .order_by(Recording.created_at)
        ).all()
        return {r.meeting_id: r for r in rows}  # later rows replace earlier ones

    @staticmethod
    def _summary(meeting: Meeting, recordings: dict[uuid.UUID, Recording]) -> MeetingSummary:
        recording = recordings.get(meeting.id)
        return MeetingSummary(
            id=meeting.id,
            title=meeting.title,
            scheduled_start=meeting.scheduled_start,
            status=meeting.status,
            processing_status=recording.status if recording else None,
        )

    def _summaries(self, meetings: list[Meeting], org: uuid.UUID) -> list[MeetingSummary]:
        recordings = self._recordings(meetings, org)
        return [self._summary(m, recordings) for m in meetings]

    def _attended(self, user: User, meetings: list[Meeting], org: uuid.UUID) -> set[uuid.UUID]:
        """Meetings the user took part in: joined the room of a live meeting, or was a
        participant of an uploaded one (no attendance is recorded for uploads)."""
        recordings = self._recordings(meetings, org)
        rows = self._db.execute(
            select(MeetingParticipant.meeting_id, MeetingParticipant.first_joined_at).where(
                MeetingParticipant.meeting_id.in_([m.id for m in meetings]),
                MeetingParticipant.organization_id == org,
                MeetingParticipant.user_id == user.id,
            )
        ).all()
        attended = set()
        for meeting_id, joined in rows:
            recording = recordings.get(meeting_id)
            live = recording is not None and recording.source == RecordingSource.LIVE
            if joined is not None or not live:
                attended.add(meeting_id)
        return attended

    # ---- analysis -----------------------------------------------------------------------

    def _current_analyses(self, meeting_ids: list[uuid.UUID], org: uuid.UUID):
        if not meeting_ids:
            return []
        return list(
            self._db.scalars(
                select(AnalysisResult).where(
                    AnalysisResult.meeting_id.in_(meeting_ids),
                    AnalysisResult.organization_id == org,
                    AnalysisResult.is_current.is_(True),
                )
            ).all()
        )

    def _analysis_summaries(self, meeting_ids: list[uuid.UUID], org: uuid.UUID):
        return {a.meeting_id: a.summary for a in self._current_analyses(meeting_ids, org)}

    def _decisions(self, meetings: list[Meeting], org: uuid.UUID) -> list[DashboardDecision]:
        """Decisions of the current analysis of each meeting, newest meeting first."""
        by_analysis = {
            a.id: a.meeting_id for a in self._current_analyses([m.id for m in meetings], org)
        }
        by_id = {m.id: m for m in meetings}
        rows = self._db.scalars(
            select(Decision).where(
                Decision.analysis_id.in_(list(by_analysis)), Decision.organization_id == org
            )
        ).all()
        order = {m.id: i for i, m in enumerate(meetings)}
        result = []
        for d in sorted(rows, key=lambda d: order[by_analysis[d.analysis_id]]):
            meeting = by_id[by_analysis[d.analysis_id]]
            result.append(
                DashboardDecision(
                    id=d.id,
                    statement=d.statement,
                    meeting_id=meeting.id,
                    meeting_title=meeting.title,
                    date=meeting.scheduled_start,
                )
            )
        return result

    def _risks(self, meetings: list[Meeting], org: uuid.UUID) -> list[DashboardRisk]:
        """Risks of the current analysis of each ended meeting, newest meeting first.
        "Raised by" is worked out as on the meeting record (EP-26)."""
        by_analysis = {
            a.id: a.meeting_id for a in self._current_analyses([m.id for m in meetings], org)
        }
        by_id = {m.id: m for m in meetings}
        rows = self._db.scalars(
            select(Risk).where(Risk.analysis_id.in_(list(by_analysis)), Risk.organization_id == org)
        ).all()
        pairs = [(r, by_analysis[r.analysis_id]) for r in rows]
        raised_by = AnalysisService(self._db, self._settings).raised_by_names(org, pairs)
        order = {m.id: i for i, m in enumerate(meetings)}
        return [
            DashboardRisk(
                id=r.id,
                description=r.description,
                raised_by=raised_by[r.id],
                meeting_id=meeting_id,
                meeting_title=by_id[meeting_id].title,
            )
            for r, meeting_id in sorted(pairs, key=lambda pair: order[pair[1]])
        ]

    def _participation(self, org: uuid.UUID) -> list[DepartmentParticipation]:
        """HR (Table 17, BR-08): per department, the live meetings held in the period
        that someone of the department was invited to, the average number of the
        department's members who joined, and the share of invited members who spoke.
        Only totals are returned; no person is named or ranked, and departments with
        fewer than MIN_DEPARTMENT_SIZE members are combined (_small_ones_together)."""
        held = list(
            self._db.scalars(
                select(Meeting.id).where(
                    Meeting.organization_id == org,
                    Meeting.status == MeetingStatus.ENDED,
                    Meeting.scheduled_start >= self._since,
                    exists().where(
                        Recording.meeting_id == Meeting.id,
                        Recording.organization_id == org,
                        Recording.source == RecordingSource.LIVE,
                    ),
                )
            ).all()
        )
        if not held:
            return []
        invited = self._db.execute(
            select(
                MeetingParticipant.meeting_id,
                MeetingParticipant.user_id,
                MeetingParticipant.first_joined_at,
                User.department,
            )
            .join(
                User,
                (User.id == MeetingParticipant.user_id)
                & (User.organization_id == MeetingParticipant.organization_id),
            )
            .where(
                MeetingParticipant.meeting_id.in_(held), MeetingParticipant.organization_id == org
            )
        ).all()
        spoke = set(
            self._db.execute(
                select(TranscriptSegment.meeting_id, TranscriptSegment.speaker_user_id)
                .where(
                    TranscriptSegment.meeting_id.in_(held),
                    TranscriptSegment.organization_id == org,
                    TranscriptSegment.speaker_user_id.is_not(None),
                )
                .distinct()
            ).all()
        )
        departments: dict[str, dict] = {}
        for meeting_id, user_id, joined, department in invited:
            d = departments.setdefault(
                department or NO_DEPARTMENT,
                {"meetings": set(), "joined": 0, "invited": 0, "spoke": 0},
            )
            d["meetings"].add(meeting_id)
            d["invited"] += 1
            d["joined"] += joined is not None
            d["spoke"] += (meeting_id, user_id) in spoke
        departments = self._small_ones_together(departments, org)
        return [
            DepartmentParticipation(
                department=name,
                meetings_held=len(d["meetings"]),
                average_participants=round(d["joined"] / len(d["meetings"]), 1),
                speaking_share=round(d["spoke"] / d["invited"], 2),
            )
            for name, d in sorted(departments.items())
        ]

    def _small_ones_together(self, departments: dict[str, dict], org: uuid.UUID) -> dict:
        """BR-08: combine the departments with fewer than MIN_DEPARTMENT_SIZE members
        into OTHER_DEPARTMENTS; leave that out too if it has fewer members in all."""
        sizes = Counter(
            department or NO_DEPARTMENT
            for department in self._db.scalars(
                select(User.department).where(User.organization_id == org)
            )
        )
        kept: dict[str, dict] = {}
        other = {"meetings": set(), "joined": 0, "invited": 0, "spoke": 0}
        other_size = 0
        for name, d in departments.items():
            if sizes[name] >= MIN_DEPARTMENT_SIZE:
                kept[name] = d
                continue
            other_size += sizes[name]
            other["meetings"] |= d["meetings"]
            for key in ("joined", "invited", "spoke"):
                other[key] += d[key]
        if other["invited"] and other_size >= MIN_DEPARTMENT_SIZE:
            kept[OTHER_DEPARTMENTS] = other
        return kept

    # ---- tasks --------------------------------------------------------------------------

    def _tasks(self, *conditions, org: uuid.UUID) -> list[Task]:
        """Tasks of the organization, the nearest due date first, no due date last."""
        return list(
            self._db.scalars(
                select(Task)
                .where(Task.organization_id == org, *conditions)
                .order_by(Task.due_date.asc().nulls_last(), Task.created_at, Task.id)
            ).all()
        )

    def _overdue(self, task: Task) -> bool:
        """Open and due before today (UTC)."""
        return task.status in OPEN and task.due_date is not None and task.due_date < self._date()

    def _date(self) -> date:
        return self._today.astimezone(UTC).date()

    def _task_summaries(self, tasks: list[Task], org: uuid.UUID) -> list[TaskSummary]:
        titles = (
            dict(
                self._db.execute(
                    select(Meeting.id, Meeting.title).where(
                        Meeting.id.in_({t.meeting_id for t in tasks}),
                        Meeting.organization_id == org,
                    )
                ).all()
            )
            if tasks
            else {}
        )
        return [
            TaskSummary(
                id=t.id,
                title=t.title,
                meeting_id=t.meeting_id,
                meeting_title=titles.get(t.meeting_id, ""),
                status=t.status,
                due_date=t.due_date,
                overdue=self._overdue(t),
            )
            for t in tasks
        ]

    def _user_names(self, user_ids: set, org: uuid.UUID) -> dict[uuid.UUID, str]:
        user_ids = {u for u in user_ids if u}
        if not user_ids:
            return {}
        return dict(
            self._db.execute(
                select(User.id, User.name).where(User.id.in_(user_ids), User.organization_id == org)
            ).all()
        )
