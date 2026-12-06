"""Meeting analysis: EP-26 (FR-MA-09, FR-TM-16).

The worker writes the analysis; this service only reads the current run and
queues a new one. Every item links to the transcript segments it came from.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import ProcessingStatus, SourceItemType
from app.core.exceptions import BadRequestError, NotFoundError
from app.core.job_queue import JobQueue
from app.models.content import AnalysisResult, Decision, Risk, SourceRef, SpeakerMapping
from app.models.meeting import Meeting, Recording
from app.models.tenant import User
from app.schemas.analysis import DecisionResponse, MeetingAnalysisResponse, RiskResponse
from app.schemas.recording import RecordingStatusResponse
from app.services.meeting_service import MeetingService
from app.services.recording_service import RecordingService


class AnalysisService:
    def __init__(self, db: Session, settings: Settings, *, queue: JobQueue | None = None) -> None:
        self._db = db
        self._settings = settings
        self._queue = queue
        self._meetings = MeetingService(db)

    def _sources(self, item_type: SourceItemType, ids: list[uuid.UUID], org_id: uuid.UUID):
        result: dict[uuid.UUID, list[str]] = {i: [] for i in ids}
        if not ids:
            return result
        rows = self._db.execute(
            select(SourceRef.item_id, SourceRef.segment_id)
            .where(
                SourceRef.organization_id == org_id,
                SourceRef.item_type == item_type,
                SourceRef.item_id.in_(ids),
            )
            .order_by(SourceRef.segment_id)
        ).all()
        for item_id, segment_id in rows:
            result[item_id].append(str(segment_id))
        return result

    def _speaker_names(self, meeting: Meeting) -> dict[str, str]:
        """Speaker label -> the mapped participant's name (uploads, UC-11)."""
        rows = self._db.execute(
            select(SpeakerMapping.speaker_label, User.name)
            .join(
                User,
                (User.id == SpeakerMapping.user_id)
                & (User.organization_id == SpeakerMapping.organization_id),
            )
            .where(
                SpeakerMapping.meeting_id == meeting.id,
                SpeakerMapping.organization_id == meeting.organization_id,
            )
        ).all()
        return dict(rows)

    def get(self, user: User, meeting_id: uuid.UUID) -> MeetingAnalysisResponse:
        meeting = self._meetings.find_visible(user, meeting_id)
        org_id = meeting.organization_id
        analysis = self._db.scalar(
            select(AnalysisResult).where(
                AnalysisResult.meeting_id == meeting.id,
                AnalysisResult.organization_id == org_id,
                AnalysisResult.is_current.is_(True),
            )
        )
        if analysis is None:
            raise NotFoundError("This meeting has no analysis yet.", code="NOT_READY")
        decisions = self._db.scalars(
            select(Decision)
            .where(Decision.analysis_id == analysis.id, Decision.organization_id == org_id)
            .order_by(Decision.id)
        ).all()
        risks = self._db.scalars(
            select(Risk)
            .where(Risk.analysis_id == analysis.id, Risk.organization_id == org_id)
            .order_by(Risk.id)
        ).all()
        decision_sources = self._sources(SourceItemType.DECISION, [d.id for d in decisions], org_id)
        risk_sources = self._sources(SourceItemType.RISK, [r.id for r in risks], org_id)
        names = self._speaker_names(meeting)
        return MeetingAnalysisResponse(
            meeting_id=meeting.id,
            run_number=analysis.run_number,
            summary=analysis.summary,
            language=analysis.language,
            decisions=[
                DecisionResponse(
                    id=d.id, statement=d.statement, source_segment_ids=decision_sources[d.id]
                )
                for d in decisions
            ],
            risks=[
                RiskResponse(
                    id=r.id,
                    description=r.description,
                    raised_by=names.get(r.raised_by_label or "", r.raised_by_label),
                    source_segment_ids=risk_sources[r.id],
                )
                for r in risks
            ],
            model_name=analysis.model_name,
            model_version=analysis.model_version,
            prompt_version=analysis.prompt_version,
            created_at=analysis.created_at,
        )

    def rerun(self, user: User, meeting_id: uuid.UUID) -> RecordingStatusResponse:
        """FR-MA-09: the organizer runs the analysis again on a Ready meeting. The
        worker then replaces only the suggested tasks nobody has reviewed yet."""
        meeting = self._meetings.find_as_organizer(user, meeting_id)
        rec = self._db.scalar(
            select(Recording)
            .where(
                Recording.meeting_id == meeting.id,
                Recording.organization_id == meeting.organization_id,
            )
            .order_by(Recording.created_at.desc())
            .limit(1)
        )
        if rec is None or rec.status != ProcessingStatus.READY:
            raise BadRequestError(
                "The analysis can be run again only on a meeting that is Ready.",
                code="INVALID_STATE",
            )
        return RecordingService(self._db, self._settings, queue=self._queue).queue_analysis(rec)
