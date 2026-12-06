"""Analysis router: EP-26 (summary, decisions and risks; run again, FR-MA-09)."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access, require_role
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.job_queue import JobQueue, get_job_queue
from app.models.tenant import User
from app.routers.meetings import MANAGER_ROLES
from app.schemas.analysis import MeetingAnalysisResponse
from app.schemas.recording import RecordingStatusResponse
from app.services.analysis_service import AnalysisService

router = APIRouter(prefix="/meetings", tags=["EP-26 – Analysis"])


@router.get(
    "/{meeting_id}/analysis",
    response_model=MeetingAnalysisResponse,
    summary="EP-26 – Summary, decisions and risks of a meeting (404 NOT_READY before)",
)
def get_analysis(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MeetingAnalysisResponse:
    return AnalysisService(db, settings).get(current_user, meeting_id)


@router.post(
    "/{meeting_id}/analysis/rerun",
    response_model=RecordingStatusResponse,
    summary="EP-26 – Run the analysis again (organizer, Ready meetings; FR-MA-09)",
)
def rerun_analysis(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    queue: JobQueue = Depends(get_job_queue),
) -> RecordingStatusResponse:
    return AnalysisService(db, settings, queue=queue).rerun(current_user, meeting_id)
