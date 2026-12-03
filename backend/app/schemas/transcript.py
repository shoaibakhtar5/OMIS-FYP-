"""Transcript and speaker-mapping schemas (EP-24, EP-25, openapi.yaml)."""

import uuid

from pydantic import Field

from app.schemas.common import CamelModel


class TranscriptSegmentResponse(CamelModel):
    """openapi TranscriptSegment. Live: speakerUserId from the track (BR-19).
    Upload: speakerLabel, and speakerUserId once the organizer has mapped it."""

    # transcript_segments.id is a number in the database (SDS Table 48); it is sent
    # as a string, like every other id in the contract.
    id: str
    meeting_id: uuid.UUID
    seq: int
    start_ms: int
    end_ms: int
    text: str
    language: str | None
    speaker_user_id: uuid.UUID | None
    speaker_label: str | None
    speaker_confirmed: bool
    confidence: float | None
    low_confidence: bool
    is_overlap: bool


class SpeakerSummary(CamelModel):
    label: str
    speech_seconds: int
    sample_segment_ids: list[str]
    user_id: uuid.UUID | None
    confirmed: bool


class SpeakerMappingItem(CamelModel):
    label: str = Field(min_length=1, max_length=20)
    user_id: uuid.UUID | None  # None means Unknown


class SpeakerMappingRequest(CamelModel):
    mappings: list[SpeakerMappingItem]
    skip: bool = False
