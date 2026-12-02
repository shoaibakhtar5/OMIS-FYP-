"""Meeting request and response schemas (EP-14 to EP-16, openapi.yaml Meeting)."""

import uuid
from datetime import datetime

from pydantic import Field, field_validator

from app.core.enums import MeetingLanguage, MeetingStatus, ProcessingStatus, RecordingSource
from app.schemas.common import CamelModel


class UserRef(CamelModel):
    """A user shown by id and name (openapi UserRef)."""

    id: uuid.UUID
    name: str


class RecordingSummary(CamelModel):
    """The meeting's recording, if any (openapi RecordingSummary)."""

    id: uuid.UUID
    source: RecordingSource
    status: ProcessingStatus
    failed_stage: str | None


class MeetingResponse(CamelModel):
    """openapi Meeting."""

    id: uuid.UUID
    org_id: uuid.UUID
    title: str
    agenda: str
    scheduled_start: datetime
    expected_minutes: int
    language: MeetingLanguage
    status: MeetingStatus
    organizer: UserRef
    participants: list[UserRef]
    join_link: str
    started_at: datetime | None
    ended_at: datetime | None
    recording: RecordingSummary | None
    created_at: datetime


def _strip_title(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        raise ValueError("Enter a title.")
    return stripped


class ScheduleMeetingRequest(CamelModel):
    """openapi ScheduleMeetingRequest (FR-MM-01)."""

    title: str = Field(max_length=200)
    agenda: str | None = None
    scheduled_start: datetime
    expected_minutes: int = Field(ge=1)
    language: MeetingLanguage
    participant_ids: list[uuid.UUID]

    _title = field_validator("title")(_strip_title)


class UpdateMeetingRequest(CamelModel):
    """openapi UpdateMeetingRequest (FR-MM-02). Every field is optional."""

    title: str | None = Field(default=None, max_length=200)
    agenda: str | None = None
    scheduled_start: datetime | None = None
    expected_minutes: int | None = Field(default=None, ge=1)
    language: MeetingLanguage | None = None
    participant_ids: list[uuid.UUID] | None = None

    _title = field_validator("title")(_strip_title)
