"""Upload, processing status, retry, file deletion and playback (EP-17 to EP-23).

FR-MM-07 to 09, 11, 13, 14; UC-10, UC-12, UC-13; BR-05, BR-10; NFR-REL-02,
NFR-PERF-05, NFR-SEC-08; SRS Figure 3 (status paths).
"""

import math
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import (
    JobStage,
    JobState,
    MeetingLanguage,
    MeetingStatus,
    ProcessingStatus,
    RecordingSource,
)
from app.core.exceptions import AppError, BadRequestError, NotFoundError
from app.core.job_queue import JobQueue
from app.core.logging import get_logger
from app.core.media import DurationReader
from app.core.security import create_playback_token
from app.core.storage import RecordingStorage
from app.models.meeting import Meeting, ProcessingJob, Recording, RecordingTrack
from app.models.tenant import User
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.meeting_repository import MeetingRepository
from app.schemas.recording import (
    RECORDING_FORMATS,
    CreateUploadRequest,
    RecordingStatusResponse,
    UploadSession,
)
from app.services.meeting_service import MeetingService

logger = get_logger(__name__)


def _upload_folder(recording_id: uuid.UUID) -> str:
    """The folder of an upload is named after its reserved (random) recording id."""
    return recording_id.hex


# While these statuses last the worker needs the file, so it cannot be deleted.
_PROCESSING = {
    ProcessingStatus.QUEUED,
    ProcessingStatus.TRANSCRIBING,
    ProcessingStatus.DIARIZING,
    ProcessingStatus.ANALYZING,
}


class FileTooLargeError(AppError):
    def __init__(self, max_bytes: int) -> None:
        super().__init__(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"The file is larger than {max_bytes // (1024 * 1024)} MB.",
        )


class GoneError(AppError):
    def __init__(self) -> None:
        super().__init__(
            status_code=410,
            code="FILE_DELETED",
            message="Playback is not available: the recording was deleted.",
        )


class RecordingService:
    def __init__(
        self,
        db: Session,
        settings: Settings,
        *,
        queue: JobQueue | None = None,
        durations: DurationReader | None = None,
        now=lambda: datetime.now(UTC),
    ) -> None:
        self._db = db
        self._settings = settings
        self._queue = queue
        self._durations = durations
        self._now = now
        self._storage = RecordingStorage(settings.recordings_dir)
        self._meetings = MeetingService(db)
        self._meeting_repo = MeetingRepository(db)
        self._audit = AuditEventRepository(db)

    # ---- lookups -------------------------------------------------------------------

    def _recording(self, user: User, recording_id: uuid.UUID) -> Recording:
        rec = self._db.scalar(
            select(Recording).where(
                Recording.id == recording_id, Recording.organization_id == user.organization_id
            )
        )
        if rec is None:
            raise NotFoundError("This recording does not exist.")
        return rec

    def _for_viewer(self, user: User, recording_id: uuid.UUID) -> tuple[Recording, Meeting]:
        rec = self._recording(user, recording_id)
        return rec, self._meetings.find_visible(user, rec.meeting_id)

    def _for_organizer(self, user: User, recording_id: uuid.UUID) -> tuple[Recording, Meeting]:
        rec = self._recording(user, recording_id)
        return rec, self._meetings.find_as_organizer(user, rec.meeting_id)

    def _upload_session(self, user: User, recording_id: uuid.UUID) -> dict:
        """An upload in progress exists only as its folder and session file, so only
        the person who started it finds it (404 for anyone else)."""
        rec = self._db.scalar(
            select(Recording).where(
                Recording.id == recording_id, Recording.organization_id == user.organization_id
            )
        )
        if rec is not None:
            self._meetings.find_as_organizer(user, rec.meeting_id)  # usual access errors
            raise BadRequestError("This upload is already complete.", code="INVALID_STATE")
        session = self._storage.read_session(_upload_folder(recording_id))
        if (
            session is None
            or session["organizationId"] != str(user.organization_id)
            or session["organizerId"] != str(user.id)
        ):
            raise NotFoundError("This recording does not exist.")
        return session

    def _total_chunks(self, size_bytes: int) -> int:
        return max(1, math.ceil(size_bytes / self._settings.upload_chunk_bytes))

    # ---- EP-17 -------------------------------------------------------------------

    def create_upload(self, user: User, body: CreateUploadRequest) -> UploadSession:
        """UC-10 (docs/ISSUES.md #23): the recording of a meeting held outside OMIS.
        The caller becomes the organizer. Nothing is written to the database yet:
        the meeting and recording ids are reserved and the details are kept in the
        upload folder. EP-19 creates the meeting, so an unfinished upload never does."""
        if not body.consent_confirmed:
            raise BadRequestError(
                "Confirm that all participants were told about the recording.",
                code="CONSENT_REQUIRED",
            )
        held_at = body.held_at if body.held_at.tzinfo else body.held_at.replace(tzinfo=UTC)
        if held_at > self._now():
            raise BadRequestError("The meeting must already have taken place.", code="FUTURE_DATE")
        file_format = body.format.lower()
        if file_format not in RECORDING_FORMATS:
            raise BadRequestError(
                "Use an MP3, WAV, M4A, OGG or WebM file.", code="UNSUPPORTED_FORMAT"
            )
        if body.size_bytes > self._settings.max_upload_bytes:
            raise FileTooLargeError(self._settings.max_upload_bytes)
        participant_ids = self._meetings.checked_participants(
            user, user.id, body.participant_ids, others_required=False
        )

        meeting_id, recording_id = uuid.uuid4(), uuid.uuid4()
        folder = self._storage.new_upload_folder(_upload_folder(recording_id))
        self._storage.write_session(
            folder,
            {
                "organizationId": str(user.organization_id),
                "organizerId": str(user.id),
                "meetingId": str(meeting_id),
                "title": body.title,
                "heldAt": held_at.isoformat(),
                "language": body.language.value,
                "participantIds": [str(p) for p in participant_ids],
                "agenda": body.agenda or "",
                "fileName": body.file_name,
                "format": file_format,
                "sizeBytes": body.size_bytes,
                # BR-05: the organizer's confirmation is kept.
                "consentConfirmedAt": self._now().isoformat(),
            },
        )
        return UploadSession(
            meeting_id=meeting_id,
            recording_id=recording_id,
            chunk_size_bytes=self._settings.upload_chunk_bytes,
            total_chunks=self._total_chunks(body.size_bytes),
        )

    # ---- EP-18 -------------------------------------------------------------------

    async def upload_chunk(
        self, user: User, recording_id: uuid.UUID, n: int, data: AsyncIterator[bytes]
    ) -> None:
        """Store one chunk; sending the same chunk again is safe (resume)."""
        session = self._upload_session(user, recording_id)
        if n >= self._total_chunks(session["sizeBytes"]):
            raise BadRequestError("Wrong chunk number.", code="INVALID_CHUNK")
        await self._storage.write_chunk(
            _upload_folder(recording_id), n, data, max_bytes=self._settings.upload_chunk_bytes
        )

    # ---- EP-19 -------------------------------------------------------------------

    def complete_upload(self, user: User, recording_id: uuid.UUID) -> RecordingStatusResponse:
        """FR-MM-08/09: check the file, then create the meeting (already ENDED) and its
        recording (Queued), and put a job on the queue."""
        session = self._upload_session(user, recording_id)
        folder = _upload_folder(recording_id)
        total = self._total_chunks(session["sizeBytes"])
        missing = sorted(set(range(total)) - self._storage.received_chunks(folder))
        if missing:
            raise AppError(
                status_code=400,
                code="INCOMPLETE_UPLOAD",
                message="The upload is incomplete. Try again.",
                details={"missingChunks": missing},
            )
        name, size = self._storage.join_chunks(folder, total, session["format"])
        if size != session["sizeBytes"]:
            self._storage.delete(folder)
            raise BadRequestError(
                "The uploaded file does not have the announced size. Upload it again.",
                code="INCOMPLETE_UPLOAD",
            )
        seconds = self._durations.seconds(self._storage.absolute(name))
        if seconds is None:
            self._storage.delete(folder)
            raise BadRequestError(
                "This file could not be read as audio. Use an MP3, WAV, M4A, OGG or WebM file.",
                code="UNSUPPORTED_FORMAT",
            )
        if seconds > self._settings.max_recording_seconds:
            self._storage.delete(folder)
            raise BadRequestError(
                "The recording is longer than three hours. Upload a shorter file.",
                code="TOO_LONG",
            )

        # The meeting is written only now, already ENDED (docs/ISSUES.md #23).
        held_at = datetime.fromisoformat(session["heldAt"])
        meeting = Meeting(
            id=uuid.UUID(session["meetingId"]),
            organization_id=user.organization_id,
            organizer_id=user.id,
            title=session["title"],
            agenda=session["agenda"],
            scheduled_start=held_at,
            expected_minutes=max(1, math.ceil(seconds / 60)),
            language=MeetingLanguage(session["language"]),
            status=MeetingStatus.ENDED,
            started_at=held_at,
            ended_at=held_at,
            consent_confirmed_at=datetime.fromisoformat(session["consentConfirmedAt"]),
            consent_confirmed_by=user.id,
        )
        self._db.add(meeting)
        self._db.flush()
        self._meeting_repo.set_participants(
            meeting.id, user.organization_id, [uuid.UUID(p) for p in session["participantIds"]]
        )
        rec = Recording(
            id=recording_id,
            organization_id=user.organization_id,
            meeting_id=meeting.id,
            source=RecordingSource.UPLOAD,
            status=ProcessingStatus.QUEUED,
            incomplete=False,
            file_path=name,
            original_name=session["fileName"],
            format=session["format"],
            size_bytes=size,
            duration_seconds=math.ceil(seconds),
        )
        self._db.add(rec)
        self._db.flush()
        job = self._new_job(rec, JobStage.TRANSCRIBE_DIARIZE)
        self._audit.append(
            org_id=user.organization_id,
            action="recording_uploaded",
            object_type="meeting",
            actor_id=user.id,
            object_id=str(meeting.id),
            object_label=meeting.title,
        )
        self._db.commit()
        self._storage.remove_session(folder)
        self._send(rec, job)
        return self._status(rec)

    def start_processing(self, rec: Recording) -> None:
        """A live meeting's tracks are complete (FR-MM-09): Recorded -> Queued, and the
        transcription job is queued as for an upload."""
        rec.status = ProcessingStatus.QUEUED
        job = self._new_job(rec, JobStage.TRANSCRIBE_DIARIZE)
        self._db.commit()
        self._send(rec, job)

    def status_of(self, rec: Recording) -> RecordingStatusResponse:
        """EP-20's answer for a recording the caller has already been checked for."""
        return self._status(rec)

    def _new_job(self, rec: Recording, stage: JobStage) -> ProcessingJob:
        """One processing_jobs row per stage and attempt (SDS Table 47)."""
        job = ProcessingJob(
            organization_id=rec.organization_id,
            recording_id=rec.id,
            stage=stage,
            state=JobState.QUEUED,
        )
        self._db.add(job)
        self._db.flush()
        return job

    def _send(self, rec: Recording, job: ProcessingJob) -> None:
        """Put the job on the queue after the commit, so the worker finds the row.
        If the queue cannot be reached the recording is Failed at stage 'queue' and
        can be retried (FR-MM-13)."""
        try:
            self._queue.enqueue_processing_job(job.id)
        except Exception:
            logger.exception("Could not queue processing job %s", job.id)
            job.state = JobState.FAILED
            job.finished_at = self._now()
            job.error = "Could not reach the job queue"
            rec.status = ProcessingStatus.FAILED
            rec.failed_stage = "queue"
            rec.error_message = "Processing could not be started. Try again in a few minutes."
            self._db.commit()

    # ---- EP-20 -------------------------------------------------------------------

    def status(self, user: User, recording_id: uuid.UUID) -> RecordingStatusResponse:
        rec, _ = self._for_viewer(user, recording_id)
        return self._status(rec)

    def _status(self, rec: Recording) -> RecordingStatusResponse:
        # recordings has no updated_at column (SDS Table 47): the last change is the
        # latest time a job of this recording was created, started or finished.
        last_job_change = self._db.scalar(
            select(
                func.max(
                    func.greatest(
                        ProcessingJob.created_at,
                        func.coalesce(ProcessingJob.started_at, ProcessingJob.created_at),
                        func.coalesce(ProcessingJob.finished_at, ProcessingJob.created_at),
                    )
                )
            ).where(ProcessingJob.recording_id == rec.id)
        )
        candidates = [t for t in (rec.created_at, last_job_change, rec.file_deleted_at) if t]
        return RecordingStatusResponse(
            recording_id=rec.id,
            meeting_id=rec.meeting_id,
            source=rec.source,
            status=rec.status,
            failed_stage=rec.failed_stage,
            error_message=rec.error_message,
            updated_at=max(candidates),
        )

    # ---- EP-21 -------------------------------------------------------------------

    def retry(self, user: User, recording_id: uuid.UUID) -> RecordingStatusResponse:
        """FR-MM-13, NFR-REL-02: process again without uploading again; a new job row."""
        rec, _ = self._for_organizer(user, recording_id)
        if rec.status != ProcessingStatus.FAILED:
            raise BadRequestError("Only a failed recording can be retried.", code="INVALID_STATE")
        if rec.failed_stage == "analyze":
            stage = JobStage.ANALYZE
        elif rec.failed_stage == "transcribe":
            stage = JobStage.TRANSCRIBE_DIARIZE
        else:
            # The queue could not be reached: send again the job that did not start.
            last_stage = self._db.scalar(
                select(ProcessingJob.stage)
                .where(ProcessingJob.recording_id == rec.id)
                .order_by(ProcessingJob.created_at.desc())
                .limit(1)
            )
            stage = last_stage or JobStage.TRANSCRIBE_DIARIZE
        # Only transcription needs the audio; the analysis reads the stored transcript,
        # so a meeting whose file was deleted can still have its analysis retried.
        if stage == JobStage.TRANSCRIBE_DIARIZE and rec.file_deleted_at is not None:
            raise BadRequestError(
                "The recording file was deleted, so it cannot be processed again.",
                code="INVALID_STATE",
            )
        rec.status = ProcessingStatus.QUEUED
        rec.failed_stage = None
        rec.error_message = None
        job = self._new_job(rec, stage)
        self._db.commit()
        self._send(rec, job)
        return self._status(rec)

    def queue_analysis(self, rec: Recording) -> RecordingStatusResponse:
        """After the speaker mapping (EP-25): Analyzing, and an ANALYZE job (SRS Figure 3).
        Commits the caller's changes together with the job."""
        rec.status = ProcessingStatus.ANALYZING
        rec.failed_stage = None
        rec.error_message = None
        job = self._new_job(rec, JobStage.ANALYZE)
        self._db.commit()
        self._send(rec, job)
        return self._status(rec)

    # ---- EP-22 -------------------------------------------------------------------

    def delete_file(self, user: User, recording_id: uuid.UUID) -> None:
        """FR-MM-14, BR-10: delete the audio (upload file or all track files); the
        transcript, analysis and tasks stay. Not while the worker still needs it."""
        rec, meeting = self._for_organizer(user, recording_id)
        if rec.file_deleted_at is not None:
            return
        if rec.status in _PROCESSING:
            raise BadRequestError(
                "The recording is still being processed. Wait until processing has finished.",
                code="INVALID_STATE",
            )
        self._storage.delete(rec.file_path)
        tracks = self._db.scalars(
            select(RecordingTrack).where(
                RecordingTrack.recording_id == rec.id,
                RecordingTrack.organization_id == rec.organization_id,
            )
        ).all()
        for track in tracks:
            self._storage.delete(track.file_path)
            track.file_path = None
        rec.file_path = None
        rec.file_deleted_at = self._now()
        self._audit.append(
            org_id=user.organization_id,
            action="recording_file_deleted",
            object_type="meeting",
            actor_id=user.id,
            object_id=str(meeting.id),
            object_label=meeting.title,
        )
        self._db.commit()

    # ---- EP-23 -------------------------------------------------------------------

    def playback_token(self, user: User, recording_id: uuid.UUID) -> tuple[str, datetime]:
        """NFR-SEC-08: a signed link for this recording, valid playback_link_minutes."""
        rec, _ = self._for_viewer(user, recording_id)
        if rec.file_deleted_at is not None:
            raise GoneError()
        if rec.source == RecordingSource.LIVE:
            # The worker mixes the participants' tracks into one file while it
            # processes the meeting (worker/pipeline/live.py). A lost track (incomplete)
            # is left out of the mix, so only the file matters here.
            if not rec.file_path:
                raise BadRequestError(
                    "Playback is available once the meeting has been processed.",
                    code="INVALID_STATE",
                )
        elif rec.incomplete or not rec.file_path:
            raise BadRequestError(
                "Playback is available once the upload is complete.", code="INVALID_STATE"
            )
        return create_playback_token(
            recording_id=rec.id,
            organization_id=rec.organization_id,
            settings=self._settings,
            now=self._now(),
        )

    def audio_file(self, recording_id: uuid.UUID, org_id: uuid.UUID) -> tuple[Recording, str]:
        """The file for a valid playback token (checked by the router)."""
        rec = self._db.scalar(
            select(Recording).where(
                Recording.id == recording_id, Recording.organization_id == org_id
            )
        )
        if rec is None:
            raise NotFoundError("This recording does not exist.")
        if rec.file_deleted_at is not None or not rec.file_path:
            raise GoneError()
        return rec, str(self._storage.absolute(rec.file_path))
