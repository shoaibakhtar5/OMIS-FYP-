"""Search meeting history: EP-36 (FR-OM-01 to FR-OM-05, UC-21).

Keyword search over the stored records, using PostgreSQL full-text search with the
'simple' configuration: words are split on spaces and punctuation and are not
stemmed, so English, Urdu and mixed text all work (FR-OM-04). Every word typed must
be in the record. Search by meaning is Future Work (SRS 4.9).

What is searched (FR-OM-01), only in meetings the user may open (FR-OM-02: the CEO
sees every meeting of the organization, everyone else the meetings they organize or
are invited to, SRS Table 15):
- MEETING: the title, agenda and the summary of the current analysis
- DECISION, RISK: those of the current analysis
- TASK: title and description of approved and later tasks (suggested and rejected
  ones are not on the meeting record of non-reviewers)
- TRANSCRIPT: transcript passages

Results are ordered by relevance (ts_rank), then by meeting date, newest first
(FR-OM-03).
"""

import uuid
from datetime import datetime

from sqlalchemy import ColumnElement, and_, exists, func, literal, or_, select
from sqlalchemy.orm import Session

from app.core.enums import TaskStatus, UserRole
from app.core.exceptions import BadRequestError
from app.models.content import AnalysisResult, Decision, Risk, TranscriptSegment
from app.models.meeting import Meeting, MeetingParticipant
from app.models.tenant import User
from app.models.workflow import Task
from app.schemas.search import SearchResult, SearchType

MIN_LENGTH = 2  # UC-21 2.b
MAX_RESULTS = 50
EXCERPT_CHARS = 160
HIDDEN_TASKS = (TaskStatus.SUGGESTED, TaskStatus.REJECTED)


def excerpt(text: str, words: list[str], size: int = EXCERPT_CHARS) -> str:
    """About size characters of text around the first search word found."""
    text = " ".join(text.split())
    if len(text) <= size:
        return text
    lower = text.lower()
    found = [i for i in (lower.find(w.lower()) for w in words) if i >= 0]
    start = max(0, min(found) - size // 4) if found else 0
    start = min(start, len(text) - size)
    part = text[start : start + size].strip()
    return ("…" if start > 0 else "") + part + ("…" if start + size < len(text) else "")


class SearchService:
    def __init__(self, db: Session) -> None:
        self._db = db

    def search(
        self,
        user: User,
        q: str,
        *,
        start_from: datetime | None = None,
        start_to: datetime | None = None,
        kind: SearchType | None = None,
        participant_id: uuid.UUID | None = None,
    ) -> list[SearchResult]:
        text = " ".join(q.split())
        if len(text) < MIN_LENGTH:
            raise BadRequestError("Enter at least two characters.", code="QUERY_TOO_SHORT")
        query = func.plainto_tsquery("simple", text)
        meetings = self._visible_meetings(user, start_from, start_to, participant_id)

        rows = []
        for name, build in (
            ("MEETING", self._meetings),
            ("DECISION", self._decisions),
            ("RISK", self._risks),
            ("TASK", self._tasks),
            ("TRANSCRIPT", self._transcript),
        ):
            if kind is None or kind == name:
                stmt = build(meetings, query, user.organization_id)
                rows.extend(self._db.execute(stmt.limit(MAX_RESULTS)).all())

        rows.sort(key=lambda r: (-r.rank, -r.meeting_date.timestamp(), str(r.id)))
        words = text.split()
        return [
            SearchResult(
                type=r.type,
                id=str(r.id),
                meeting_id=r.meeting_id,
                meeting_title=r.meeting_title,
                meeting_date=r.meeting_date,
                excerpt=excerpt(r.text, words),
            )
            for r in rows[:MAX_RESULTS]
        ]

    # ---- which meetings (FR-OM-02, FR-OM-05) -------------------------------------------

    def _visible_meetings(self, user, start_from, start_to, participant_id):
        """The meetings the user may open, narrowed by the filters."""
        org_id = user.organization_id

        def invited(user_id) -> ColumnElement[bool]:
            return or_(
                Meeting.organizer_id == user_id,
                exists().where(
                    MeetingParticipant.meeting_id == Meeting.id,
                    MeetingParticipant.organization_id == org_id,
                    MeetingParticipant.user_id == user_id,
                ),
            )

        stmt = select(Meeting.id, Meeting.title, Meeting.scheduled_start).where(
            Meeting.organization_id == org_id
        )
        if user.role != UserRole.CEO:
            stmt = stmt.where(invited(user.id))
        if participant_id is not None:
            stmt = stmt.where(invited(participant_id))
        if start_from is not None:
            stmt = stmt.where(Meeting.scheduled_start >= start_from)
        if start_to is not None:
            stmt = stmt.where(Meeting.scheduled_start < start_to)  # "to" is exclusive
        return stmt.subquery("visible")

    # ---- one query per record type (FR-OM-01) ------------------------------------------

    @staticmethod
    def _columns(kind: str, item_id, meetings, text, vector, query):
        return (
            literal(kind).label("type"),
            item_id.label("id"),
            meetings.c.id.label("meeting_id"),
            meetings.c.title.label("meeting_title"),
            meetings.c.scheduled_start.label("meeting_date"),
            text.label("text"),
            func.ts_rank(vector, query).label("rank"),
        )

    @staticmethod
    def _current(org_id):
        """Only the current analysis of a meeting counts (FR-MA-10)."""
        return and_(AnalysisResult.is_current.is_(True), AnalysisResult.organization_id == org_id)

    def _meetings(self, meetings, query, org_id):
        """Title, agenda and the current summary, as one MEETING result."""
        summary = func.coalesce(AnalysisResult.summary, "")
        text = meetings.c.title + ". " + func.coalesce(Meeting.agenda, "") + " " + summary
        vector = func.to_tsvector("simple", text)
        return (
            select(*self._columns("MEETING", meetings.c.id, meetings, text, vector, query))
            .join(Meeting, Meeting.id == meetings.c.id)
            .outerjoin(
                AnalysisResult,
                and_(AnalysisResult.meeting_id == meetings.c.id, self._current(org_id)),
            )
            .where(vector.op("@@")(query))
        )

    def _decisions(self, meetings, query, org_id):
        return (
            select(
                *self._columns(
                    "DECISION",
                    Decision.id,
                    meetings,
                    Decision.statement,
                    Decision.search_vector,
                    query,
                )
            )
            .join(AnalysisResult, AnalysisResult.meeting_id == meetings.c.id)
            .join(Decision, Decision.analysis_id == AnalysisResult.id)
            .where(self._current(org_id), Decision.organization_id == org_id)
            .where(Decision.search_vector.op("@@")(query))
        )

    def _risks(self, meetings, query, org_id):
        return (
            select(
                *self._columns(
                    "RISK", Risk.id, meetings, Risk.description, Risk.search_vector, query
                )
            )
            .join(AnalysisResult, AnalysisResult.meeting_id == meetings.c.id)
            .join(Risk, Risk.analysis_id == AnalysisResult.id)
            .where(self._current(org_id), Risk.organization_id == org_id)
            .where(Risk.search_vector.op("@@")(query))
        )

    def _tasks(self, meetings, query, org_id):
        text = Task.title + ". " + Task.description
        return (
            select(*self._columns("TASK", Task.id, meetings, text, Task.search_vector, query))
            .join(Task, Task.meeting_id == meetings.c.id)
            .where(Task.organization_id == org_id, Task.status.not_in(HIDDEN_TASKS))
            .where(Task.search_vector.op("@@")(query))
        )

    def _transcript(self, meetings, query, org_id):
        return (
            select(
                *self._columns(
                    "TRANSCRIPT",
                    TranscriptSegment.id,
                    meetings,
                    TranscriptSegment.text,
                    TranscriptSegment.search_vector,
                    query,
                )
            )
            .join(TranscriptSegment, TranscriptSegment.meeting_id == meetings.c.id)
            .where(TranscriptSegment.organization_id == org_id)
            .where(TranscriptSegment.search_vector.op("@@")(query))
        )
