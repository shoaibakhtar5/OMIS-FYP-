"""Live meeting schemas: EP-38 to EP-41 (openapi StartMeetingRequest, JoinTokenRequest,
JoinToken, RoomParticipant, RoomState)."""

import uuid
from datetime import datetime

from app.core.enums import MeetingStatus
from app.schemas.common import CamelModel
from app.schemas.meeting import UserRef


class StartMeetingRequest(CamelModel):
    notice_acknowledged: bool


class JoinTokenRequest(CamelModel):
    notice_acknowledged: bool
    # UC-23 4.c: enter without a microphone; no track is recorded.
    listener: bool = False


class JoinTokenResponse(CamelModel):
    token: str
    server_url: str
    expires_at: datetime
    listener: bool


class RoomParticipant(CamelModel):
    user: UserRef
    muted: bool
    # The active speaker changes many times a second; the browser gets it from
    # LiveKit directly. The API answers false.
    speaking: bool
    listener: bool
    joined_at: datetime


class RoomState(CamelModel):
    meeting_id: uuid.UUID
    status: MeetingStatus
    started_at: datetime | None
    participants: list[RoomParticipant]
    max_participants: int
