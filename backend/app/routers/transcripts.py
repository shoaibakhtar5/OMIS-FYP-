"""Transcript and speaker mapping router: EP-24 and EP-25 (UC-11, FR-SP-04 to 07)."""

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access, require_role
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.job_queue import JobQueue, get_job_queue
from app.models.tenant import User
from app.routers.meetings import MANAGER_ROLES
from app.schemas.common import Paginated
from app.schemas.recording import RecordingStatusResponse
from app.schemas.transcript import (
    SpeakerMappingRequest,
    SpeakerSummary,
    TranscriptSegmentResponse,
)
from app.services.transcript_service import TranscriptService

router = APIRouter(prefix="/meetings", tags=["EP-24 to EP-25 – Transcript and speakers"])


@router.get(
    "/{meeting_id}/transcript",
    response_model=Paginated[TranscriptSegmentResponse],
    summary="EP-24 – Transcript segments, paged (FR-SP-06)",
)
def get_transcript(
    meeting_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200, alias="pageSize"),
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Paginated[TranscriptSegmentResponse]:
    return TranscriptService(db, settings).transcript(current_user, meeting_id, page, page_size)


@router.get(
    "/{meeting_id}/speakers",
    response_model=list[SpeakerSummary],
    summary="EP-25 – Speaker labels of an uploaded recording (organizer only)",
)
def list_speakers(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[SpeakerSummary]:
    return TranscriptService(db, settings).speakers(current_user, meeting_id)


@router.put(
    "/{meeting_id}/speaker-mapping",
    response_model=RecordingStatusResponse,
    summary="EP-25 – Save or skip the speaker mapping; the meeting moves to Analyzing (UC-11)",
)
def save_speaker_mapping(
    meeting_id: uuid.UUID,
    body: SpeakerMappingRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    queue: JobQueue = Depends(get_job_queue),
) -> RecordingStatusResponse:
    service = TranscriptService(db, settings, queue=queue)
    return service.save_mapping(current_user, meeting_id, body)
