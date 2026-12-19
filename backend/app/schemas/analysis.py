"""Analysis schemas: EP-26 (openapi MeetingAnalysis, Decision, Risk)."""

import uuid
from datetime import datetime

from app.core.enums import AnalysisLanguage
from app.schemas.common import CamelModel


class DecisionResponse(CamelModel):
    id: uuid.UUID
    statement: str
    source_segment_ids: list[str]  # bigint ids sent as strings, like the transcript's


class RiskResponse(CamelModel):
    id: uuid.UUID
    description: str
    raised_by: str | None  # the mapped participant's name, else the speaker label
    source_segment_ids: list[str]


class MeetingAnalysisResponse(CamelModel):
    meeting_id: uuid.UUID
    run_number: int
    summary: str
    language: AnalysisLanguage
    decisions: list[DecisionResponse]
    risks: list[RiskResponse]
    model_name: str
    model_version: str
    prompt_version: str
    created_at: datetime
