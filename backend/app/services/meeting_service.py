"""Meeting rules: schedule, list, view, edit, cancel, delete (EP-14 to EP-16).

FR-MM-01 to 03, UC-07, UC-08, UC-11, UC-12, BR-07, BR-10, BR-12, BR-14, BR-15,
SRS Table 15. The organization always comes from the signed-in user (DD-05).
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.enums import (
    AuditAction,
    MeetingStatus,
    NotificationType,
    RecordingSource,
    UserRole,
    UserStatus,
)
from app.core.exceptions import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from app.models.meeting import Meeting
from app.models.tenant import User
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.meeting_repository import MeetingRepository
from app.schemas.meeting import (
    MeetingResponse,
    RecordingSummary,
    ScheduleMeetingRequest,
    UpdateMeetingRequest,
    UserRef,
)
from app.services.notification_service import NotificationService

# Fields that may still change once a meeting has started or has a recording (FR-MM-02).
_FIELDS_AFTER_START = {"title", "agenda"}


def _utc(value: datetime) -> datetime:
    """Treat a time without a zone as UTC (NFR-INT-01)."""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _iso(value: object) -> object:
    """Make a value JSON-friendly for the history log."""
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, list):
        return [_iso(v) for v in value]
    return getattr(value, "value", value)


class MeetingService:
    def __init__(self, db: Session, *, now=lambda: datetime.now(UTC)) -> None:
        self._db = db
        self._meetings = MeetingRepository(db)
        self._audit = AuditEventRepository(db)
        self._now = now

    # ---- access (SRS Table 15) -----------------------------------------------

    def find_visible(self, user: User, meeting_id: uuid.UUID) -> Meeting:
        """404 outside the organization; 403 NO_ACCESS if the user may not see it."""
        meeting = self._meetings.get(meeting_id, user.organization_id)
        if meeting is None:
            raise NotFoundError("This meeting does not exist.")
        if user.role == UserRole.CEO or meeting.organizer_id == user.id:
            return meeting
        if user.id in self._meetings.participant_ids(meeting.id, user.organization_id):
            return meeting
        raise ForbiddenError("You do not have access to this meeting.", code="NO_ACCESS")

    def find_as_organizer(self, user: User, meeting_id: uuid.UUID) -> Meeting:
        meeting = self.find_visible(user, meeting_id)
        if meeting.organizer_id != user.id:
            raise ForbiddenError(
                "Only the organizer of this meeting can do this.", code="ORGANIZER_ONLY"
            )
        return meeting

    def _notify(self, meeting: Meeting, user_ids: set[uuid.UUID], kind) -> None:
        """FR-NT-01: participants hear about a meeting change; the organizer made it."""
        NotificationService(self._db).notify(
            meeting.organization_id, user_ids - {meeting.organizer_id}, kind, meeting.id
        )

    # ---- participants (FR-MM-01, BR-14) ----------------------------------------

    def checked_participants(
        self, user: User, organizer_id: uuid.UUID, ids, *, others_required: bool = True
    ) -> list[uuid.UUID]:
        """Organizer first, then the others. Each must be an active user of the
        organization; a Super Admin cannot take part, because they may not read
        meeting content (BR-07). An upload may list nobody else (EP-17)."""
        others = {pid for pid in ids if pid != organizer_id}
        if not others and others_required:
            raise BadRequestError(
                "Add at least one participant besides yourself.", code="NO_PARTICIPANTS"
            )
        found = self._meetings.active_users_of_org(others, user.organization_id)
        valid = {
            u.id for u in found if u.status == UserStatus.ACTIVE and u.role != UserRole.SUPER_ADMIN
        }
        if valid != others:
            raise BadRequestError(
                "Participants must be active users of your organization.",
                code="INVALID_PARTICIPANT",
            )
        return [organizer_id, *sorted(others)]

    def _check_future(self, start: datetime) -> None:
        if _utc(start) <= self._now():
            raise BadRequestError("Choose a date and time in the future.", code="PAST_DATE")

    # ---- EP-14 -------------------------------------------------------------------

    def schedule(self, user: User, body: ScheduleMeetingRequest) -> MeetingResponse:
        """FR-MM-01: the scheduling user becomes the organizer and a participant."""
        self._check_future(body.scheduled_start)
        participant_ids = self.checked_participants(user, user.id, body.participant_ids)
        meeting = self._meetings.add(
            Meeting(
                organization_id=user.organization_id,
                organizer_id=user.id,
                title=body.title,
                agenda=body.agenda or "",
                scheduled_start=_utc(body.scheduled_start),
                expected_minutes=body.expected_minutes,
                language=body.language,
                status=MeetingStatus.SCHEDULED,
            )
        )
        self._meetings.set_participants(meeting.id, user.organization_id, participant_ids)
        self._notify(meeting, set(participant_ids), NotificationType.MEETING_SCHEDULED)
        self._db.commit()
        return self._views(user.organization_id, [meeting])[0]

    def list_meetings(
        self,
        user: User,
        *,
        status: MeetingStatus | None,
        q: str | None,
        start_from: datetime | None,
        start_to: datetime | None,
        page: int,
        page_size: int,
    ) -> tuple[list[MeetingResponse], int]:
        meetings, total = self._meetings.list_visible(
            org_id=user.organization_id,
            user_id=user.id,
            sees_all=user.role == UserRole.CEO,
            status=status,
            q=q.strip() if q else None,
            start_from=_utc(start_from) if start_from else None,
            start_to=_utc(start_to) if start_to else None,
            page=page,
            page_size=page_size,
        )
        return self._views(user.organization_id, meetings), total

    # ---- EP-15 -------------------------------------------------------------------

    def get(self, user: User, meeting_id: uuid.UUID) -> MeetingResponse:
        return self._views(user.organization_id, [self.find_visible(user, meeting_id)])[0]

    def update(
        self, user: User, meeting_id: uuid.UUID, body: UpdateMeetingRequest
    ) -> MeetingResponse:
        """FR-MM-02: before the start everything can change; once started or with
        a recording only title and agenda (and the participants of an upload)."""
        meeting = self.find_as_organizer(user, meeting_id)
        org_id = user.organization_id
        changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}

        recording = self._meetings.recordings_by_meeting([meeting.id], org_id).get(meeting.id)
        if meeting.status != MeetingStatus.SCHEDULED or recording is not None:
            allowed = set(_FIELDS_AFTER_START)
            if recording is not None and recording.source == RecordingSource.UPLOAD:
                allowed.add("participant_ids")
            if set(changes) - allowed:
                raise BadRequestError(
                    "After a meeting has started only the title and agenda can change.",
                    code="INVALID_STATE",
                )
        elif "scheduled_start" in changes:
            self._check_future(changes["scheduled_start"])
            changes["scheduled_start"] = _utc(changes["scheduled_start"])

        history: dict[str, dict] = {}
        before = self._meetings.participant_ids(meeting.id, org_id)
        if "participant_ids" in changes:
            after = self.checked_participants(
                user, meeting.organizer_id, changes.pop("participant_ids")
            )
            if set(before) != set(after):
                self._meetings.set_participants(meeting.id, org_id, after)
                history["participantIds"] = {
                    "from": _iso(sorted(before)),
                    "to": _iso(sorted(after)),
                }
        for field, value in changes.items():
            old = getattr(meeting, field)
            if old != value:
                setattr(meeting, field, value)
                history[field] = {"from": _iso(old), "to": _iso(value)}

        if history:
            self._meetings.add_history(
                meeting_id=meeting.id, org_id=org_id, changed_by=user.id, changes=history
            )
            # FR-NT-01: people added are invited, those removed are told it is off for
            # them, and those who stay are told it changed.
            after = set(self._meetings.participant_ids(meeting.id, org_id))
            self._notify(meeting, after - set(before), NotificationType.MEETING_SCHEDULED)
            self._notify(meeting, set(before) - after, NotificationType.MEETING_CANCELLED)
            self._notify(meeting, after & set(before), NotificationType.MEETING_CHANGED)
        self._db.commit()
        return self._views(org_id, [meeting])[0]

    # ---- EP-16 -------------------------------------------------------------------

    def cancel(self, user: User, meeting_id: uuid.UUID) -> MeetingResponse:
        """FR-MM-02: only a scheduled meeting without a recording can be cancelled."""
        meeting = self.find_as_organizer(user, meeting_id)
        org_id = user.organization_id
        if meeting.status == MeetingStatus.IN_PROGRESS:
            raise BadRequestError(
                "This meeting is live. End it from the meeting room instead of cancelling it.",
                code="INVALID_STATE",
            )
        if meeting.status == MeetingStatus.CANCELLED:
            raise BadRequestError("This meeting is already cancelled.", code="INVALID_STATE")
        has_recording = bool(self._meetings.recordings_by_meeting([meeting.id], org_id))
        if meeting.status == MeetingStatus.ENDED or has_recording:
            raise BadRequestError(
                "This meeting has already taken place, so it cannot be cancelled.",
                code="INVALID_STATE",
            )
        meeting.status = MeetingStatus.CANCELLED
        self._meetings.add_history(
            meeting_id=meeting.id,
            org_id=org_id,
            changed_by=user.id,
            changes={"status": {"from": "SCHEDULED", "to": "CANCELLED"}},
        )
        participants = set(self._meetings.participant_ids(meeting.id, org_id))
        self._notify(meeting, participants, NotificationType.MEETING_CANCELLED)
        self._db.commit()
        return self._views(org_id, [meeting])[0]

    def delete(self, user: User, meeting_id: uuid.UUID) -> None:
        """UC-12: delete the meeting and all its data, unless a task is Approved or
        In Progress (BR-10); the deletion is written to the audit log (FR-UM-16)."""
        meeting = self.find_as_organizer(user, meeting_id)
        org_id = user.organization_id
        blocking = self._meetings.active_task_ids(meeting.id, org_id)
        if blocking:
            raise ConflictError(
                "This meeting has approved or in-progress tasks, so it cannot be deleted.",
                code="HAS_ACTIVE_TASKS",
                details={"taskIds": [str(t) for t in blocking]},
            )
        title, deleted_id = meeting.title, meeting.id
        self._meetings.delete(meeting)
        self._audit.append(
            org_id=org_id,
            action=AuditAction.MEETING_DELETED.value,
            object_type="meeting",
            actor_id=user.id,
            object_id=str(deleted_id),
            object_label=title,
        )
        self._db.commit()

    # ---- views -------------------------------------------------------------------

    def _views(self, org_id: uuid.UUID, meetings: list[Meeting]) -> list[MeetingResponse]:
        """Build openapi Meeting objects with three queries for the whole page."""
        ids = [m.id for m in meetings]
        participants = self._meetings.participants_by_meeting(ids, org_id)
        recordings = self._meetings.recordings_by_meeting(ids, org_id)
        organizer_names = self._meetings.user_names({m.organizer_id for m in meetings}, org_id)

        views = []
        for m in meetings:
            # Organizer first, then the others by name (as the frontend mock does).
            people = participants[m.id]
            ordered = [p for p in people if p[0] == m.organizer_id] + [
                p for p in people if p[0] != m.organizer_id
            ]
            rec = recordings.get(m.id)
            if m.status == MeetingStatus.IN_PROGRESS:
                # A live meeting's recording exists from the start (its tracks are
                # written into it) but is shown once the meeting has ended: Recorded,
                # then Queued (FR-MM-09); while held, the meeting is In Progress.
                rec = None
            views.append(
                MeetingResponse(
                    id=m.id,
                    org_id=m.organization_id,
                    title=m.title,
                    agenda=m.agenda or "",
                    scheduled_start=m.scheduled_start,
                    expected_minutes=m.expected_minutes,
                    language=m.language,
                    status=m.status,
                    organizer=UserRef(
                        id=m.organizer_id,
                        name=organizer_names.get(m.organizer_id, "Unknown user"),
                    ),
                    participants=[UserRef(id=pid, name=name) for pid, name in ordered],
                    # FR-MM-01 join link: the frontend's device check and join page.
                    join_link=f"/meetings/{m.id}/join",
                    started_at=m.started_at,
                    ended_at=m.ended_at,
                    recording=(
                        RecordingSummary(
                            id=rec.id,
                            source=rec.source,
                            status=rec.status,
                            failed_stage=rec.failed_stage,
                        )
                        if rec
                        else None
                    ),
                    created_at=m.created_at,
                )
            )
        return views
