"""Upload and recording status schemas (EP-17 to EP-23, openapi.yaml)."""

import uuid
from datetime import datetime

from pydantic import Field

from app.core.enums import ProcessingStatus, RecordingSource
from app.schemas.common import CamelModel

# openapi RecordingFormat (FR-MM-07)
RECORDING_FORMATS = ("mp3", "wav", "m4a", "ogg", "webm")


class CreateUploadSessionRequest(CamelModel):
    """openapi CreateUploadSessionRequest. format and sizeBytes are checked in the
    service, so a wrong value gives the contract's UNSUPPORTED_FORMAT / FILE_TOO_LARGE."""

    file_name: str = Field(min_length=1, max_length=255)
    size_bytes: int = Field(ge=1)
    format: str
    consent_confirmed: bool


class UploadSession(CamelModel):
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
