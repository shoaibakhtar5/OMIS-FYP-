"""Meeting repository: every query is scoped by organization_id (DBR-02, DD-05)."""

import uuid
from datetime import datetime

from sqlalchemy import delete, exists, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.enums import MeetingStatus, RecordingSource, TaskStatus
from app.models.meeting import Meeting, MeetingHistory, MeetingParticipant, Recording
from app.models.tenant import User
from app.models.workflow import Notification, Task


def _escape_like(text: str) -> str:
    """Make % and _ in a search text match themselves."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _upload_in_progress():
    """An upload that has started but is not complete yet."""
    return (Recording.source == RecordingSource.UPLOAD) & Recording.incomplete


def _not_being_uploaded(org_id: uuid.UUID):
    """EP-17/EP-19 (docs/ISSUES.md #23): the meeting of an upload exists for users
    only once its upload is complete. Until then the row is there (the recording
    points to it) but every read leaves it out."""
    return ~exists().where(
        Recording.meeting_id == Meeting.id,
        Recording.organization_id == org_id,
        _upload_in_progress(),
    )


class MeetingRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    # ---- reads -----------------------------------------------------------

    def get(self, meeting_id: uuid.UUID, org_id: uuid.UUID) -> Meeting | None:
        return self._db.scalar(
            select(Meeting).where(
                Meeting.id == meeting_id,
                Meeting.organization_id == org_id,
                _not_being_uploaded(org_id),
            )
        )

    def participant_ids(self, meeting_id: uuid.UUID, org_id: uuid.UUID) -> list[uuid.UUID]:
        return list(
            self._db.scalars(
                select(MeetingParticipant.user_id).where(
                    MeetingParticipant.meeting_id == meeting_id,
                    MeetingParticipant.organization_id == org_id,
                )
            ).all()
        )

    def list_visible(
        self,
        *,
        org_id: uuid.UUID,
        user_id: uuid.UUID,
        sees_all: bool,
        status: MeetingStatus | None,
        q: str | None,
        start_from: datetime | None,
        start_to: datetime | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Meeting], int]:
        """Meetings of the organization the user may see, newest first (FR-MM-03).

        sees_all: the CEO sees every meeting of the organization; everyone else
        only meetings they organize or are invited to (SRS Table 15).
        """
        stmt = select(Meeting).where(Meeting.organization_id == org_id, _not_being_uploaded(org_id))
        if not sees_all:
            invited = exists().where(
                MeetingParticipant.meeting_id == Meeting.id,
                MeetingParticipant.organization_id == org_id,
                MeetingParticipant.user_id == user_id,
            )
            stmt = stmt.where(or_(Meeting.organizer_id == user_id, invited))
        if status is not None:
            stmt = stmt.where(Meeting.status == status)
        if q:
            stmt = stmt.where(Meeting.title.ilike(f"%{_escape_like(q)}%", escape="\\"))
        if start_from is not None:
            stmt = stmt.where(Meeting.scheduled_start >= start_from)
        if start_to is not None:
            stmt = stmt.where(Meeting.scheduled_start < start_to)  # "to" is exclusive

        total = self._db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        rows = self._db.scalars(
            stmt.order_by(Meeting.scheduled_start.desc(), Meeting.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(rows), total

    def participants_by_meeting(
        self, meeting_ids: list[uuid.UUID], org_id: uuid.UUID
    ) -> dict[uuid.UUID, list[tuple[uuid.UUID, str]]]:
        """(user id, name) of the participants of each meeting, in one query."""
        result: dict[uuid.UUID, list[tuple[uuid.UUID, str]]] = {m: [] for m in meeting_ids}
        if not meeting_ids:
            return result
        rows = self._db.execute(
            select(MeetingParticipant.meeting_id, User.id, User.name)
            .join(
                User,
                (User.id == MeetingParticipant.user_id)
                & (User.organization_id == MeetingParticipant.organization_id),
            )
            .where(
                MeetingParticipant.meeting_id.in_(meeting_ids),
                MeetingParticipant.organization_id == org_id,
            )
            .order_by(User.name)
        ).all()
        for meeting_id, user_id, name in rows:
            result[meeting_id].append((user_id, name))
        return result

    def user_names(self, user_ids: set[uuid.UUID], org_id: uuid.UUID) -> dict[uuid.UUID, str]:
        if not user_ids:
            return {}
        rows = self._db.execute(
            select(User.id, User.name).where(User.id.in_(user_ids), User.organization_id == org_id)
        ).all()
        return dict(rows)

    def recordings_by_meeting(
        self, meeting_ids: list[uuid.UUID], org_id: uuid.UUID
    ) -> dict[uuid.UUID, Recording]:
        """The meeting's recording. An upload that is still in progress does not
        count yet: the recording exists for users only once the upload is complete
        (FR-MM-08, FR-MM-09)."""
        if not meeting_ids:
            return {}
        rows = self._db.scalars(
            select(Recording).where(
                Recording.meeting_id.in_(meeting_ids),
                Recording.organization_id == org_id,
                ~_upload_in_progress(),
            )
        ).all()
        return {r.meeting_id: r for r in rows}

    def active_task_ids(self, meeting_id: uuid.UUID, org_id: uuid.UUID) -> list[uuid.UUID]:
        """Tasks that block deleting the meeting: Approved or In Progress (BR-10)."""
        return list(
            self._db.scalars(
                select(Task.id).where(
                    Task.meeting_id == meeting_id,
                    Task.organization_id == org_id,
                    Task.status.in_([TaskStatus.APPROVED, TaskStatus.IN_PROGRESS]),
                )
            ).all()
        )

    def active_users_of_org(self, user_ids: set[uuid.UUID], org_id: uuid.UUID) -> list[User]:
        if not user_ids:
            return []
        return list(
            self._db.scalars(
                select(User).where(User.id.in_(user_ids), User.organization_id == org_id)
            ).all()
        )

    # ---- writes ----------------------------------------------------------

    def add(self, meeting: Meeting) -> Meeting:
        self._db.add(meeting)
        self._db.flush()
        return meeting

    def set_participants(
        self, meeting_id: uuid.UUID, org_id: uuid.UUID, user_ids: list[uuid.UUID]
    ) -> None:
        """Make the participant list exactly user_ids (keeps rows of people who stay)."""
        current = set(self.participant_ids(meeting_id, org_id))
        wanted = set(user_ids)
        if current - wanted:
            self._db.execute(
                delete(MeetingParticipant).where(
                    MeetingParticipant.meeting_id == meeting_id,
                    MeetingParticipant.organization_id == org_id,
                    MeetingParticipant.user_id.in_(current - wanted),
                )
            )
        for user_id in wanted - current:
            self._db.add(
                MeetingParticipant(meeting_id=meeting_id, user_id=user_id, organization_id=org_id)
            )
        self._db.flush()

    def add_history(
        self, *, meeting_id: uuid.UUID, org_id: uuid.UUID, changed_by: uuid.UUID, changes: dict
    ) -> None:
        """Change log for edits and cancellations (SDS Table 47, UC-08)."""
        self._db.add(
            MeetingHistory(
                organization_id=org_id,
                meeting_id=meeting_id,
                changed_by=changed_by,
                changes=changes,
            )
        )
        self._db.flush()

    def delete(self, meeting: Meeting) -> None:
        """Delete the meeting; its participants, history, recording, transcript,
        analysis and tasks go with it (ON DELETE CASCADE, UC-12)."""
        # The notifications foreign key is ON DELETE SET NULL on the pair
        # (meeting_id, organization_id); organization_id is NOT NULL, so clear only
        # meeting_id first (docs/ISSUES.md item 22).
        self._db.execute(
            update(Notification)
            .where(
                Notification.meeting_id == meeting.id,
                Notification.organization_id == meeting.organization_id,
            )
            .values(meeting_id=None)
        )
        self._db.delete(meeting)
        self._db.flush()
