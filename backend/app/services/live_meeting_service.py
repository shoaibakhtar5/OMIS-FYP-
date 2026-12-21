"""Live meetings: EP-38 to EP-42 (UC-09, UC-23, UC-24; FR-MM-04 to 06, 09, 10, 16 to 24).

The browser talks to the LiveKit server directly; this service decides who may enter
(join tokens), opens and closes the room, and keeps the record:
- start (EP-38): the organizer, at or after the scheduled time, after acknowledging
  the recording notice. Creates the room, the recording (folder named after it) and
  sets the meeting In Progress.
- join token (EP-39): only invited participants, only while the meeting is in
  progress, after the notice, while fewer than 10 are present. A rejoin gets a new
  token for the same identity (FR-MM-10).
- end (EP-40): the organizer. Closes the room, which disconnects everyone and stops
  every track recording; the meeting is Ended and the recording Recorded.
- LiveKit webhooks (EP-42): join and leave times (FR-MM-23); a microphone track
  appearing starts its recording to its own file, with its offset from the start
  (FR-MM-21, FR-MM-10); a finished file completes the track; a room that closed by
  itself (everyone gone for 5 minutes) ends the meeting (FR-MM-18).
When the meeting has ended and every track file is finished, the recording is
queued for transcription (Recorded -> Queued, FR-MM-09). A track whose recording
failed is marked incomplete and the others are processed (UC-24 4.a).
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import MeetingStatus, ProcessingStatus, RecordingSource
from app.core.exceptions import (
    AppError,
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
)
from app.core.job_queue import JobQueue
from app.core.livekit import LiveKit, LiveKitError, is_microphone
from app.core.logging import get_logger
from app.core.storage import RecordingStorage
from app.models.meeting import Meeting, MeetingParticipant, Recording, RecordingTrack
from app.models.tenant import User
from app.repositories.meeting_repository import MeetingRepository
from app.schemas.live import (
    JoinTokenRequest,
    JoinTokenResponse,
    RoomParticipant,
    RoomState,
    StartMeetingRequest,
)
from app.schemas.meeting import UserRef
from app.schemas.recording import RecordingStatusResponse
from app.services.meeting_service import MeetingService
from app.services.recording_service import RecordingService

logger = get_logger(__name__)

TRACK_EXTENSION = "ogg"  # LiveKit records an audio track as Ogg Opus, unchanged


class RtcUnavailableError(AppError):
    """UC-09 4.b: the RTC server cannot be reached."""

    def __init__(self) -> None:
        super().__init__(
            status_code=503,
            code="RTC_UNAVAILABLE",
            message=(
                "Live meetings are not available now. "
                "You can upload a recording of the meeting instead."
            ),
        )


def _from_nanoseconds(value) -> datetime | None:
    return datetime.fromtimestamp(int(value) / 1e9, UTC) if value and int(value) else None


class LiveMeetingService:
    def __init__(
        self,
        db: Session,
        settings: Settings,
        livekit: LiveKit,
        *,
        queue: JobQueue | None = None,
        now=lambda: datetime.now(UTC),
    ) -> None:
        self._db = db
        self._settings = settings
        self._livekit = livekit
        self._queue = queue
        self._now = now
        self._meetings = MeetingService(db, now=now)
        self._repo = MeetingRepository(db)
        self._storage = RecordingStorage(settings.recordings_dir)

    # ---- helpers -----------------------------------------------------------------------

    def _participant(self, meeting: Meeting, user_id: uuid.UUID) -> MeetingParticipant | None:
        return self._db.scalar(
            select(MeetingParticipant).where(
                MeetingParticipant.meeting_id == meeting.id,
                MeetingParticipant.organization_id == meeting.organization_id,
                MeetingParticipant.user_id == user_id,
            )
        )

    def _recording(self, meeting: Meeting, *, lock: bool = False) -> Recording | None:
        stmt = select(Recording).where(
            Recording.meeting_id == meeting.id,
            Recording.organization_id == meeting.organization_id,
        )
        return self._db.scalar(stmt.with_for_update() if lock else stmt)

    def _token(self, meeting: Meeting, user: User, listener: bool) -> JoinTokenResponse:
        token, expires_at = self._livekit.join_token(
            room=meeting.room_id,
            identity=str(user.id),
            name=user.name,
            listener=listener,
            minutes=self._settings.join_token_minutes,
        )
        return JoinTokenResponse(
            token=token,
            server_url=self._settings.livekit_url,
            expires_at=expires_at,
            listener=listener,
        )

    def _present(self, meeting: Meeting) -> list[MeetingParticipant]:
        """Who is in the room now: joined and not left since (FR-MM-23)."""
        return list(
            self._db.scalars(
                select(MeetingParticipant).where(
                    MeetingParticipant.meeting_id == meeting.id,
                    MeetingParticipant.organization_id == meeting.organization_id,
                    MeetingParticipant.first_joined_at.is_not(None),
                    MeetingParticipant.last_left_at.is_(None),
                )
            ).all()
        )

    # ---- EP-38 ---------------------------------------------------------------------------

    def start(self, user: User, meeting_id: uuid.UUID, body: StartMeetingRequest):
        meeting = self._meetings.find_as_organizer(user, meeting_id)
        if not body.notice_acknowledged:
            raise BadRequestError(
                "Acknowledge the recording notice first.", code="NOTICE_REQUIRED"
            )  # FR-MM-05
        if meeting.status != MeetingStatus.SCHEDULED:
            raise BadRequestError("Only a scheduled meeting can be started.", code="INVALID_STATE")
        if self._now() < meeting.scheduled_start:  # FR-MM-16: at or after the time
            raise BadRequestError(
                "This meeting can be started at its scheduled time.", code="TOO_EARLY"
            )

        room = str(meeting.id)
        try:
            self._livekit.create_room(room)
        except LiveKitError as exc:
            logger.warning("Could not create the live room: %s", exc)
            raise RtcUnavailableError() from exc

        now = self._now()
        meeting.status = MeetingStatus.IN_PROGRESS
        meeting.started_at = now
        meeting.room_id = room
        rec = Recording(
            organization_id=meeting.organization_id,
            meeting_id=meeting.id,
            source=RecordingSource.LIVE,
            # Shown only once the meeting has ended (FR-MM-09, MeetingService._views).
            status=ProcessingStatus.RECORDED,
            incomplete=False,
        )
        self._db.add(rec)
        self._db.flush()
        self._storage.new_upload_folder(rec.id.hex)  # the track files go here
        self._participant(meeting, user.id).notice_ack_at = now
        self._repo.add_history(
            meeting_id=meeting.id,
            org_id=meeting.organization_id,
            changed_by=user.id,
            changes={"status": {"from": "SCHEDULED", "to": "IN_PROGRESS"}},
        )
        self._db.commit()
        return self._token(meeting, user, listener=False)

    # ---- EP-39 ---------------------------------------------------------------------------

    def join_token(self, user: User, meeting_id: uuid.UUID, body: JoinTokenRequest):
        meeting = self._repo.get(meeting_id, user.organization_id)
        if meeting is None:
            raise NotFoundError("This meeting does not exist.")
        participant = self._participant(meeting, user.id)
        if participant is None:  # also the CEO: seeing a meeting is not being invited
            raise ForbiddenError("You are not invited to this meeting.", code="NOT_INVITED")
        if meeting.status == MeetingStatus.SCHEDULED:
            raise ConflictError(
                "This meeting has not started yet. Try again when the host starts it.",
                code="NOT_STARTED",
            )
        if meeting.status == MeetingStatus.ENDED:
            raise ConflictError("This meeting has ended.", code="MEETING_ENDED")
        if meeting.status == MeetingStatus.CANCELLED:
            raise ConflictError("This meeting was cancelled.", code="MEETING_CANCELLED")
        if not body.notice_acknowledged:
            raise BadRequestError("Acknowledge the recording notice first.", code="NOTICE_REQUIRED")
        others = [p for p in self._present(meeting) if p.user_id != user.id]
        if len(others) >= self._settings.max_live_participants:  # FR-MM-24
            raise ConflictError(
                f"This meeting is full ({self._settings.max_live_participants} people).",
                code="MEETING_FULL",
            )
        if participant.notice_ack_at is None:
            participant.notice_ack_at = self._now()  # FR-MM-05, FR-MM-23
        self._db.commit()
        return self._token(meeting, user, listener=body.listener)

    # ---- EP-40 ---------------------------------------------------------------------------

    def end(self, user: User, meeting_id: uuid.UUID) -> RecordingStatusResponse:
        meeting = self._meetings.find_as_organizer(user, meeting_id)
        if meeting.status != MeetingStatus.IN_PROGRESS:
            raise BadRequestError("Only a live meeting can be ended.", code="INVALID_STATE")
        self._finish(meeting, changed_by=user.id)
        try:
            self._livekit.close_room(meeting.room_id)  # disconnects everyone (FR-MM-18)
        except LiveKitError as exc:
            # Ended for OMIS anyway; LiveKit closes an empty room by itself.
            logger.warning("Could not close the live room: %s", exc)
        rec = self._recording(meeting)
        self._queue_when_tracks_are_done(meeting)
        self._db.refresh(rec)
        return RecordingService(self._db, self._settings, queue=self._queue).status_of(rec)

    def _finish(self, meeting: Meeting, *, changed_by: uuid.UUID, reason: str | None = None):
        now = self._now()
        meeting.status = MeetingStatus.ENDED
        meeting.ended_at = now
        for p in self._present(meeting):
            p.last_left_at = now
        changes: dict = {"status": {"from": "IN_PROGRESS", "to": "ENDED"}}
        if reason:
            changes["reason"] = reason
        self._repo.add_history(
            meeting_id=meeting.id,
            org_id=meeting.organization_id,
            changed_by=changed_by,
            changes=changes,
        )
        self._db.commit()

    def _queue_when_tracks_are_done(self, meeting: Meeting) -> None:
        """Recorded -> Queued once the meeting has ended and no track file is still
        being written. duration_ms is set when the recorder has finished a file."""
        rec = self._recording(meeting, lock=True)
        if (
            rec is None
            or meeting.status != MeetingStatus.ENDED
            or rec.status != ProcessingStatus.RECORDED
        ):
            self._db.commit()
            return
        tracks = self._tracks(rec)
        if any(t.duration_ms is None for t in tracks):
            self._db.commit()  # more files to come (egress_ended webhooks)
            return
        if not any(t.complete for t in tracks):
            rec.status = ProcessingStatus.FAILED
            rec.failed_stage = "record"
            rec.error_message = "No audio was recorded in this meeting."
            self._db.commit()
            return
        rec.incomplete = any(not t.complete for t in tracks)  # UC-24 4.a
        RecordingService(self._db, self._settings, queue=self._queue).start_processing(rec)

    def _tracks(self, rec: Recording) -> list[RecordingTrack]:
        return list(
            self._db.scalars(
                select(RecordingTrack).where(
                    RecordingTrack.recording_id == rec.id,
                    RecordingTrack.organization_id == rec.organization_id,
                )
            ).all()
        )

    # ---- EP-41 ---------------------------------------------------------------------------

    def room(self, user: User, meeting_id: uuid.UUID) -> RoomState:
        meeting = self._meetings.find_visible(user, meeting_id)
        participants: list[RoomParticipant] = []
        if meeting.status == MeetingStatus.IN_PROGRESS:
            try:
                members = self._livekit.members(meeting.room_id)
            except LiveKitError as exc:
                raise RtcUnavailableError() from exc
            ids = {}
            for m in members:
                try:
                    ids[m] = uuid.UUID(m.identity)
                except ValueError:
                    continue  # not one of our users (e.g. the recorder)
            names = self._repo.user_names(set(ids.values()), meeting.organization_id)
            participants = [
                RoomParticipant(
                    user=UserRef(id=user_id, name=names[user_id]),
                    muted=m.muted,
                    speaking=False,
                    listener=m.listener,
                    joined_at=m.joined_at,
                )
                for m, user_id in ids.items()
                if user_id in names
            ]
        return RoomState(
            meeting_id=meeting.id,
            status=meeting.status,
            started_at=meeting.started_at,
            participants=participants,
            max_participants=self._settings.max_live_participants,
        )

    # ---- EP-42: LiveKit webhooks ---------------------------------------------------------

    def handle_event(self, event: dict) -> None:
        """One LiveKit webhook, already verified (LiveKit.verify_webhook)."""
        kind = event.get("event", "")
        egress = event.get("egressInfo") or {}
        room = (event.get("room") or {}).get("name") or egress.get("roomName")
        meeting = room and self._db.scalar(select(Meeting).where(Meeting.room_id == room))
        if not meeting:
            return  # not one of our rooms
        at = datetime.fromtimestamp(int(event.get("createdAt") or 0), UTC)
        if at.year < 2000:
            at = self._now()
        identity = (event.get("participant") or {}).get("identity", "")

        if kind == "participant_joined":
            self._joined(meeting, identity, at)
        elif kind == "participant_left":
            self._left(meeting, identity, at)
        elif kind == "track_published":
            self._record(meeting, identity, event.get("track") or {}, at)
        elif kind == "egress_ended":
            self._track_finished(meeting, egress)
        elif kind == "room_finished" and meeting.status == MeetingStatus.IN_PROGRESS:
            # FR-MM-18, UC-24 1.a: everyone left 5 minutes ago and LiveKit closed it.
            self._finish(meeting, changed_by=meeting.organizer_id, reason="room empty")
            self._queue_when_tracks_are_done(meeting)

    def _member(self, meeting: Meeting, identity: str) -> MeetingParticipant | None:
        try:
            user_id = uuid.UUID(identity)
        except ValueError:
            return None
        return self._participant(meeting, user_id)

    def _joined(self, meeting: Meeting, identity: str, at: datetime) -> None:
        p = self._member(meeting, identity)
        if p is not None:
            p.first_joined_at = p.first_joined_at or at  # FR-MM-23
            p.last_left_at = None  # present again (FR-MM-10)
            self._db.commit()

    def _left(self, meeting: Meeting, identity: str, at: datetime) -> None:
        p = self._member(meeting, identity)
        if p is not None:
            p.last_left_at = at
            self._db.commit()

    def _record(self, meeting: Meeting, identity: str, track: dict, at: datetime) -> None:
        """FR-MM-21: a microphone track appeared; record it to its own file. A rejoin
        publishes a new track, recorded to a new file with its own offset (FR-MM-10).
        Video is never recorded (FR-MM-22)."""
        p = self._member(meeting, identity)
        track_id = track.get("sid", "")
        if p is None or not is_microphone(track) or not track_id:
            return
        rec = self._recording(meeting)
        if meeting.status != MeetingStatus.IN_PROGRESS or rec is None:
            return
        relative = f"{rec.id.hex}/{identity}-{track_id}.{TRACK_EXTENSION}"
        if self._db.scalar(select(RecordingTrack.id).where(RecordingTrack.file_path == relative)):
            return  # LiveKit sent this webhook again
        row = RecordingTrack(
            organization_id=meeting.organization_id,
            recording_id=rec.id,
            user_id=p.user_id,
            file_path=relative,
            offset_ms=max(0, int((at - meeting.started_at) / timedelta(milliseconds=1))),
            complete=False,
        )
        self._db.add(row)
        self._db.commit()
        target = f"{self._settings.livekit_recordings_dir.rstrip('/')}/{relative}"
        try:
            self._livekit.record_track(meeting.room_id, track_id, target)
        except LiveKitError as exc:
            logger.error("Could not start recording a track: %s", exc)
            row.duration_ms = 0  # finished, without a file: incomplete (UC-24 4.a)
            self._db.commit()

    def _track_finished(self, meeting: Meeting, egress: dict) -> None:
        """The recorder finished a file: complete, or incomplete if it failed."""
        files = egress.get("fileResults") or ([egress["file"]] if egress.get("file") else [])
        if not files:
            return
        prefix = self._settings.livekit_recordings_dir.rstrip("/") + "/"
        relative = (files[0].get("filename") or "").removeprefix(prefix)
        rec = self._recording(meeting)
        track = rec and self._db.scalar(
            select(RecordingTrack).where(
                RecordingTrack.recording_id == rec.id,
                RecordingTrack.organization_id == rec.organization_id,
                RecordingTrack.file_path == relative,
            )
        )
        if not track:
            return
        track.complete = egress.get("status") == "EGRESS_COMPLETE"
        track.duration_ms = int(int(files[0].get("duration") or 0) / 1_000_000)
        started = _from_nanoseconds(files[0].get("startedAt"))
        if started and meeting.started_at:  # the file's real start (FR-MM-21)
            track.offset_ms = max(
                0, int((started - meeting.started_at) / timedelta(milliseconds=1))
            )
        self._db.commit()
        self._queue_when_tracks_are_done(meeting)
