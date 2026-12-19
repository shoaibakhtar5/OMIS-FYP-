"""Live meeting router: EP-38 to EP-42 (UC-09, UC-23, UC-24)."""

import uuid

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access, require_role
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AuthenticationError
from app.core.job_queue import JobQueue, get_job_queue
from app.core.livekit import LiveKit, WebhookSignatureError, get_livekit
from app.models.tenant import User
from app.routers.meetings import MANAGER_ROLES
from app.schemas.live import JoinTokenRequest, JoinTokenResponse, RoomState, StartMeetingRequest
from app.schemas.recording import RecordingStatusResponse
from app.services.live_meeting_service import LiveMeetingService

router = APIRouter(tags=["EP-38 to EP-42 – Live meetings"])


def _service(db, settings, livekit, queue=None) -> LiveMeetingService:
    return LiveMeetingService(db, settings, livekit, queue=queue)


@router.post(
    "/meetings/{meeting_id}/start",
    response_model=JoinTokenResponse,
    summary="EP-38 – Start a live meeting; returns the organizer's join token (UC-09)",
)
def start_meeting(
    meeting_id: uuid.UUID,
    body: StartMeetingRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    livekit: LiveKit = Depends(get_livekit),
) -> JoinTokenResponse:
    return _service(db, settings, livekit).start(current_user, meeting_id, body)


@router.post(
    "/meetings/{meeting_id}/join-token",
    response_model=JoinTokenResponse,
    summary="EP-39 – Join token for an invited participant (UC-23, FR-MM-04)",
)
def issue_join_token(
    meeting_id: uuid.UUID,
    body: JoinTokenRequest,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    livekit: LiveKit = Depends(get_livekit),
) -> JoinTokenResponse:
    return _service(db, settings, livekit).join_token(current_user, meeting_id, body)


@router.post(
    "/meetings/{meeting_id}/end",
    response_model=RecordingStatusResponse,
    summary="EP-40 – End a live meeting; processing starts (UC-24, FR-MM-18)",
)
def end_meeting(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    livekit: LiveKit = Depends(get_livekit),
    queue: JobQueue = Depends(get_job_queue),
) -> RecordingStatusResponse:
    return _service(db, settings, livekit, queue).end(current_user, meeting_id)


@router.get(
    "/meetings/{meeting_id}/room",
    response_model=RoomState,
    summary="EP-41 – Who is in the room and their mute state (FR-MM-19)",
)
def room_state(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_meeting_access(touch=False)),  # polled
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    livekit: LiveKit = Depends(get_livekit),
) -> RoomState:
    return _service(db, settings, livekit).room(current_user, meeting_id)


@router.post(
    "/rtc/events",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-42 – Webhook from the LiveKit server, never from the browser (CI-12)",
)
async def rtc_events(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    livekit: LiveKit = Depends(get_livekit),
    queue: JobQueue = Depends(get_job_queue),
) -> Response:
    """LiveKit signs each webhook: the Authorization header is a JWT made with our API
    secret that carries the SHA-256 of the body. Anything else is refused."""
    body = await request.body()
    try:
        event = livekit.verify_webhook(body, request.headers.get("Authorization"))
    except WebhookSignatureError as exc:
        raise AuthenticationError("Invalid webhook signature.", code="INVALID_SIGNATURE") from exc
    # The database work is ordinary blocking code: run it off the event loop.
    await run_in_threadpool(_service(db, settings, livekit, queue).handle_event, event)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
