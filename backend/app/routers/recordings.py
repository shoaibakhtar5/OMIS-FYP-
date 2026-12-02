"""Recordings router: EP-17 to EP-23 and the playback audio link (UC-10, UC-12, UC-13)."""

import uuid

import jwt
from fastapi import APIRouter, Depends, Path, Query, Request, Response, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access, require_role
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import ForbiddenError
from app.core.job_queue import JobQueue, get_job_queue
from app.core.media import DurationReader, get_duration_reader
from app.core.security import decode_playback_token
from app.models.tenant import User
from app.routers.meetings import MANAGER_ROLES
from app.schemas.recording import (
    CreateUploadSessionRequest,
    PlaybackUrl,
    RecordingStatusResponse,
    UploadSession,
)
from app.services.recording_service import RecordingService

router = APIRouter(tags=["EP-17 to EP-23 – Recordings"])

_MEDIA_TYPES = {
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "m4a": "audio/mp4",
    "ogg": "audio/ogg",
    "webm": "audio/webm",
}


@router.post(
    "/meetings/{meeting_id}/recordings",
    response_model=UploadSession,
    status_code=status.HTTP_201_CREATED,
    summary="EP-17 – Create an upload session with the consent flag (UC-10, BR-05)",
)
def create_upload_session(
    meeting_id: uuid.UUID,
    body: CreateUploadSessionRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UploadSession:
    return RecordingService(db, settings).create_upload_session(current_user, meeting_id, body)


@router.put(
    "/recordings/{recording_id}/chunks/{n}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-18 – Upload a chunk (numbered from 0; sending it again is safe)",
)
async def upload_chunk(
    recording_id: uuid.UUID,
    request: Request,
    n: int = Path(ge=0),
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    await RecordingService(db, settings).upload_chunk(
        current_user, recording_id, n, request.stream()
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/recordings/{recording_id}/complete",
    response_model=RecordingStatusResponse,
    summary="EP-19 – Complete the upload and queue processing (FR-MM-08, FR-MM-09)",
)
def complete_upload(
    recording_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    queue: JobQueue = Depends(get_job_queue),
    durations: DurationReader = Depends(get_duration_reader),
) -> RecordingStatusResponse:
    service = RecordingService(db, settings, queue=queue, durations=durations)
    return service.complete_upload(current_user, recording_id)


@router.get(
    "/recordings/{recording_id}/status",
    response_model=RecordingStatusResponse,
    summary="EP-20 – Processing status (polled, FR-MM-11)",
)
def get_recording_status(
    recording_id: uuid.UUID,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RecordingStatusResponse:
    return RecordingService(db, settings).status(current_user, recording_id)


@router.post(
    "/recordings/{recording_id}/retry",
    response_model=RecordingStatusResponse,
    summary="EP-21 – Retry a failed recording (FR-MM-13, NFR-REL-02)",
)
def retry_recording(
    recording_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    queue: JobQueue = Depends(get_job_queue),
) -> RecordingStatusResponse:
    return RecordingService(db, settings, queue=queue).retry(current_user, recording_id)


@router.delete(
    "/recordings/{recording_id}/file",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-22 – Delete the recording file; transcript, analysis and tasks stay (FR-MM-14)",
)
def delete_recording_file(
    recording_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    RecordingService(db, settings).delete_file(current_user, recording_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/recordings/{recording_id}/playback-url",
    response_model=PlaybackUrl,
    summary="EP-23 – Time-limited playback link (NFR-SEC-08)",
)
def get_playback_url(
    recording_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PlaybackUrl:
    token, expires_at = RecordingService(db, settings).playback_token(current_user, recording_id)
    url = request.url_for("stream_recording_audio", recording_id=str(recording_id))
    return PlaybackUrl(url=str(url.include_query_params(token=token)), expires_at=expires_at)


@router.get(
    "/recordings/{recording_id}/audio",
    name="stream_recording_audio",
    summary="EP-23 – The audio behind a playback link (signed token, no login; supports seeking)",
)
def stream_recording_audio(
    recording_id: uuid.UUID,
    token: str = Query(min_length=1),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    try:
        org_id = decode_playback_token(token, recording_id, settings)
    except jwt.PyJWTError as exc:
        raise ForbiddenError(
            "This playback link is invalid or has expired. Open the recording again.",
            code="LINK_INVALID",
        ) from exc
    rec, path = RecordingService(db, settings).audio_file(recording_id, org_id)
    return FileResponse(
        path,
        media_type=_MEDIA_TYPES.get(rec.format or "", "application/octet-stream"),
        content_disposition_type="inline",
    )
