"""Upload and recording status schemas (EP-17 to EP-23, openapi.yaml)."""

import uuid
from datetime import datetime

from pydantic import Field, field_validator

from app.core.enums import MeetingLanguage, ProcessingStatus, RecordingSource
from app.schemas.common import CamelModel
from app.schemas.meeting import _strip_title

# openapi RecordingFormat (FR-MM-07)
RECORDING_FORMATS = ("mp3", "wav", "m4a", "ogg", "webm")


class CreateUploadRequest(CamelModel):
    """openapi CreateUploadRequest: a meeting held outside OMIS and its file (EP-17,
    docs/ISSUES.md #23). format and sizeBytes are checked in the service, so a wrong
    value gives the contract's UNSUPPORTED_FORMAT / FILE_TOO_LARGE."""

    title: str = Field(max_length=120)
    held_at: datetime
    language: MeetingLanguage
    participant_ids: list[uuid.UUID]
    agenda: str | None = None
    file_name: str = Field(min_length=1, max_length=255)
    size_bytes: int = Field(ge=1)
    format: str
    consent_confirmed: bool

    _title = field_validator("title")(_strip_title)


class UploadSession(CamelModel):
    meeting_id: uuid.UUID
    recording_id: uuid.UUID
    chunk_size_bytes: int
    total_chunks: int


class RecordingStatusResponse(CamelModel):
    recording_id: uuid.UUID
    meeting_id: uuid.UUID
    source: RecordingSource
    status: ProcessingStatus
    failed_stage: str | None
    error_message: str | None
    updated_at: datetime


class PlaybackUrl(CamelModel):
    url: str
    expires_at: datetime
