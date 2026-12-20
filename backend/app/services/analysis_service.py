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
from app.models.content import (
    AnalysisResult,
    Decision,
    Risk,
    SourceRef,
    SpeakerMapping,
    TranscriptSegment,
)
from app.models.meeting import Recording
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

    def _sources(
        self, item_type: SourceItemType, ids: list[uuid.UUID], org_id: uuid.UUID
    ) -> dict[uuid.UUID, list[TranscriptSegment]]:
        """The segments each item cites, in transcript order."""
        result: dict[uuid.UUID, list[TranscriptSegment]] = {i: [] for i in ids}
        if not ids:
            return result
        rows = self._db.execute(
            select(SourceRef.item_id, TranscriptSegment)
            .join(
                TranscriptSegment,
                (TranscriptSegment.id == SourceRef.segment_id)
                & (TranscriptSegment.organization_id == SourceRef.organization_id),
            )
            .where(
                SourceRef.organization_id == org_id,
                SourceRef.item_type == item_type,
                SourceRef.item_id.in_(ids),
            )
            .order_by(TranscriptSegment.seq)
        ).all()
        for item_id, segment in rows:
            result[item_id].append(segment)
        return result

    @staticmethod
    def _in_transcript_order(items: list, sources: dict) -> list:
        """Items in the order the meeting reached them: by the first passage each cites
        (ids are random UUIDs, so they give no order). Items with no source go last."""

        def first_passage(item) -> int:
            cited = sources[item.id]
            return cited[0].seq if cited else 2**31

        return sorted(items, key=first_passage)

    def _speaker_names(
        self, meeting_ids: set[uuid.UUID], org_id: uuid.UUID
    ) -> dict[uuid.UUID, dict[str, str]]:
        """Per meeting: speaker label -> the mapped participant's name (uploads, UC-11)."""
        result: dict[uuid.UUID, dict[str, str]] = {m: {} for m in meeting_ids}
        if not meeting_ids:
            return result
        rows = self._db.execute(
            select(SpeakerMapping.meeting_id, SpeakerMapping.speaker_label, User.name)
            .join(
                User,
                (User.id == SpeakerMapping.user_id)
                & (User.organization_id == SpeakerMapping.organization_id),
            )
            .where(
                SpeakerMapping.meeting_id.in_(meeting_ids),
                SpeakerMapping.organization_id == org_id,
            )
        ).all()
        for meeting_id, label, name in rows:
            result[meeting_id][label] = name
        return result

    def _user_names(self, user_ids: set[uuid.UUID], org_id: uuid.UUID) -> dict[uuid.UUID, str]:
        if not user_ids:
            return {}
        rows = self._db.execute(
            select(User.id, User.name).where(User.id.in_(user_ids), User.organization_id == org_id)
        ).all()
        return dict(rows)

    @staticmethod
    def _raised_by(
        risk: Risk,
        cited: list[TranscriptSegment],
        user_names: dict[uuid.UUID, str],
        mapped: dict[str, str],
    ) -> str | None:
        """FR-MA-04: who raised the risk. The speaker of the first passage it cites:
        the track owner in a live meeting, the mapped participant in an upload; an
        unmapped upload speaker keeps its label (SPEAKER_02)."""
        first = cited[0] if cited else None
        if first is not None and first.speaker_user_id in user_names:
            return user_names[first.speaker_user_id]
        label = risk.raised_by_label or (first.speaker_label if first else None)
        return mapped.get(label or "", label)

    def raised_by_names(
        self, org_id: uuid.UUID, risks: list[tuple[Risk, uuid.UUID]]
    ) -> dict[uuid.UUID, str | None]:
        """Who raised each risk; risks are given with their meeting id. Also used by
        the CEO dashboard (EP-35), so both show the same name."""
        sources = self._sources(SourceItemType.RISK, [r.id for r, _m in risks], org_id)
        speakers = {s.speaker_user_id for cited in sources.values() for s in cited}
        user_names = self._user_names(speakers - {None}, org_id)
        mapped = self._speaker_names({m for _r, m in risks}, org_id)
        return {r.id: self._raised_by(r, sources[r.id], user_names, mapped[m]) for r, m in risks}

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
            select(Decision).where(
                Decision.analysis_id == analysis.id, Decision.organization_id == org_id
            )
        ).all()
        risks = self._db.scalars(
            select(Risk).where(Risk.analysis_id == analysis.id, Risk.organization_id == org_id)
        ).all()
        decision_sources = self._sources(SourceItemType.DECISION, [d.id for d in decisions], org_id)
        risk_sources = self._sources(SourceItemType.RISK, [r.id for r in risks], org_id)
        raised_by = self.raised_by_names(org_id, [(r, meeting.id) for r in risks])
        return MeetingAnalysisResponse(
            meeting_id=meeting.id,
            run_number=analysis.run_number,
            summary=analysis.summary,
            language=analysis.language,
            decisions=[
                DecisionResponse(
                    id=d.id,
                    statement=d.statement,
                    source_segment_ids=[str(s.id) for s in decision_sources[d.id]],
                )
                for d in self._in_transcript_order(decisions, decision_sources)
            ],
            risks=[
                RiskResponse(
                    id=r.id,
                    description=r.description,
                    raised_by=raised_by[r.id],
                    source_segment_ids=[str(s.id) for s in risk_sources[r.id]],
                )
                for r in self._in_transcript_order(risks, risk_sources)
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
            # Locked until the job is queued: two clicks at once cannot both pass the
            # Ready check and queue two runs.
            .with_for_update()
        )
        if rec is None or rec.status != ProcessingStatus.READY:
            raise BadRequestError(
                "The analysis can be run again only on a meeting that is Ready.",
                code="INVALID_STATE",
            )
        return RecordingService(self._db, self._settings, queue=self._queue).queue_analysis(rec)
