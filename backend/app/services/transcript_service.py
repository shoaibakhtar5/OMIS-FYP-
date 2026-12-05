"""Transcript reading and speaker mapping (EP-24, EP-25).

FR-SP-04 to FR-SP-07, BR-13 (transcripts are not edited), UC-11. The speaker of an
uploaded segment is never written into the segment: the mapping lives in
speaker_mappings and is joined when the transcript is read, so mapping a speaker
does not change the transcript.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import ProcessingStatus, RecordingSource
from app.core.exceptions import BadRequestError
from app.core.job_queue import JobQueue
from app.models.content import SpeakerMapping, TranscriptSegment
from app.models.meeting import Meeting, Recording
from app.models.tenant import User
from app.repositories.meeting_repository import MeetingRepository
from app.schemas.common import Paginated
from app.schemas.recording import RecordingStatusResponse
from app.schemas.transcript import (
    SpeakerMappingRequest,
    SpeakerSummary,
    TranscriptSegmentResponse,
)
from app.services.meeting_service import MeetingService
from app.services.recording_service import RecordingService

# How many segments of each speaker EP-25 offers as examples.
SAMPLE_SEGMENTS = 3

# The mapping is saved while the recording waits for it, or later on a Ready meeting
# to correct it (UC-11 1.a, docs/ISSUES.md #26). Either way the analysis runs again.
MAPPABLE = (ProcessingStatus.AWAITING_SPEAKER_MAPPING, ProcessingStatus.READY)


class TranscriptService:
    def __init__(self, db: Session, settings: Settings, *, queue: JobQueue | None = None) -> None:
        self._db = db
        self._settings = settings
        self._queue = queue
        self._meetings = MeetingService(db)
        self._meeting_repo = MeetingRepository(db)

    def _mappings(self, meeting: Meeting) -> dict[str, SpeakerMapping]:
        rows = self._db.scalars(
            select(SpeakerMapping).where(
                SpeakerMapping.meeting_id == meeting.id,
                SpeakerMapping.organization_id == meeting.organization_id,
            )
        ).all()
        return {row.speaker_label: row for row in rows}

    # ---- EP-24 -------------------------------------------------------------------

    def transcript(
        self, user: User, meeting_id: uuid.UUID, page: int, page_size: int
    ) -> Paginated[TranscriptSegmentResponse]:
        meeting = self._meetings.find_visible(user, meeting_id)
        where = (
            TranscriptSegment.meeting_id == meeting.id,
            TranscriptSegment.organization_id == meeting.organization_id,
        )
        total = self._db.scalar(select(func.count()).select_from(TranscriptSegment).where(*where))
        rows = self._db.scalars(
            select(TranscriptSegment)
            .where(*where)
            .order_by(TranscriptSegment.seq)
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        mappings = self._mappings(meeting)
        threshold = self._settings.low_confidence_below
        items = []
        for seg in rows:
            mapping = mappings.get(seg.speaker_label or "")
            live = seg.speaker_user_id is not None  # the track's owner (BR-19)
            items.append(
                TranscriptSegmentResponse(
                    id=str(seg.id),
                    meeting_id=seg.meeting_id,
                    seq=seg.seq,
                    start_ms=seg.start_ms,
                    end_ms=seg.end_ms,
                    text=seg.text,
                    language=seg.language,
                    speaker_user_id=seg.speaker_user_id
                    if live
                    else (mapping.user_id if mapping else None),
                    speaker_label=seg.speaker_label,
                    speaker_confirmed=live or bool(mapping and mapping.confirmed),
                    confidence=seg.confidence,
                    low_confidence=seg.confidence is not None and seg.confidence < threshold,
                    is_overlap=seg.is_overlap,
                )
            )
        return Paginated(items=items, total=total, page=page, page_size=page_size)

    # ---- EP-25 -------------------------------------------------------------------

    def _upload_recording(self, meeting: Meeting) -> Recording:
        rec = self._db.scalar(
            select(Recording)
            .where(
                Recording.meeting_id == meeting.id,
                Recording.organization_id == meeting.organization_id,
                Recording.source == RecordingSource.UPLOAD,
            )
            .order_by(Recording.created_at.desc())
            .limit(1)
        )
        if rec is None:
            raise BadRequestError(
                "Speaker labels exist only for uploaded recordings.", code="INVALID_STATE"
            )
        return rec

    def speakers(self, user: User, meeting_id: uuid.UUID) -> list[SpeakerSummary]:
        meeting = self._meetings.find_as_organizer(user, meeting_id)
        self._upload_recording(meeting)
        segments = self._db.execute(
            select(
                TranscriptSegment.id,
                TranscriptSegment.speaker_label,
                TranscriptSegment.start_ms,
                TranscriptSegment.end_ms,
            )
            .where(
                TranscriptSegment.meeting_id == meeting.id,
                TranscriptSegment.organization_id == meeting.organization_id,
            )
            .order_by(TranscriptSegment.seq)
        ).all()
        result = []
        for label, mapping in sorted(self._mappings(meeting).items()):
            own = [s for s in segments if s.speaker_label == label]
            result.append(
                SpeakerSummary(
                    label=label,
                    speech_seconds=round(sum(s.end_ms - s.start_ms for s in own) / 1000),
                    sample_segment_ids=[str(s.id) for s in own[:SAMPLE_SEGMENTS]],
                    user_id=mapping.user_id,
                    confirmed=mapping.confirmed,
                )
            )
        return result

    def save_mapping(
        self, user: User, meeting_id: uuid.UUID, body: SpeakerMappingRequest
    ) -> RecordingStatusResponse:
        """UC-11: each label -> one participant or Unknown (null); or skip, which
        leaves every label unconfirmed. Then the analysis is queued (on a Ready
        meeting it runs again; FR-MA-09)."""
        meeting = self._meetings.find_as_organizer(user, meeting_id)
        rec = self._upload_recording(meeting)
        if rec.status not in MAPPABLE:
            raise BadRequestError(
                "The speakers can be mapped only after the transcript is ready and "
                "while no processing is running.",
                code="INVALID_STATE",
            )
        if not body.skip:
            rows = self._mappings(meeting)
            participants = set(self._meeting_repo.participant_ids(meeting.id, user.organization_id))
            labels = [item.label for item in body.mappings]
            if len(labels) != len(set(labels)) or not set(labels) <= set(rows):
                raise BadRequestError(
                    "Each speaker label must be one of this recording's, given once.",
                    code="INVALID_MAPPING",
                )
            for item in body.mappings:
                if item.user_id is not None and item.user_id not in participants:
                    raise BadRequestError(
                        "A speaker can be mapped only to a participant of this meeting.",
                        code="INVALID_PARTICIPANT",
                    )
            for item in body.mappings:
                rows[item.label].user_id = item.user_id
                rows[item.label].confirmed = True
        return RecordingService(self._db, self._settings, queue=self._queue).queue_analysis(rec)
