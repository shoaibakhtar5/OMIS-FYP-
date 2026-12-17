"""The ANALYZE stage: summary, decisions, risks and suggested tasks (UC-15, UC-16).

FR-MA-01 to FR-MA-13 and FR-TM-01 to FR-TM-04. The stage only talks to a
LanguageModel (worker/adapters/llm.py), so the model and where it runs can change
without touching this file.

1. Build the speaker-tagged transcript; only the text and the participants' names
   and roles are sent (FR-MA-13). Long transcripts are sent in parts (FR-MA-08).
2. Ask for JSON fitting AnalysisOutput; check it and ask again up to two more times
   if it does not fit (FR-MA-06). Service errors are retried three times with a
   growing delay (FR-MA-12).
3. Keep only items that cite segments that exist (the model can invent text).
4. Match the names in each action item to a participant in code (owners.py).
5. Save everything in one transaction and set the recording Ready. A new run
   replaces the earlier analysis and the suggested tasks nobody has reviewed yet;
   approved and rejected tasks stay (FR-MA-09).
"""

import json
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import Connection, Engine, text

from worker import notify
from worker.adapters.llm import LanguageModel, LanguageModelError
from worker.pipeline.owners import Participant, suggest_owner
from worker.pipeline.speech import StageError

PROMPT_VERSION = "analysis-v1"
PROMPT_FILE = Path(__file__).resolve().parents[1] / "prompts" / "analysis_v1.md"
COMBINE_INSTRUCTIONS = (
    "You receive the summaries of consecutive parts of one meeting. Write one summary "
    "in English, at most 300 words: the purpose of the meeting, the main topics and the "
    "outcomes. Use only what the part summaries say. Return JSON fitting the schema."
)

FORMAT_ATTEMPTS = 3  # the first request and two more (FR-MA-06)
SERVICE_RETRIES = 3  # after the first try (FR-MA-12)


# ---- the structure the model must return (FR-MA-02 to FR-MA-05) -------------------


class DecisionOut(BaseModel):
    statement: str = Field(min_length=1)
    segments: list[int]


class RiskOut(BaseModel):
    description: str = Field(min_length=1)
    segments: list[int]


class ActionItemOut(BaseModel):
    title: str = Field(min_length=1)
    description: str = ""
    speaker: str | None = None
    named_person: str | None = None
    due_date: str | None = None
    segments: list[int]


class AnalysisOutput(BaseModel):
    summary: str
    decisions: list[DecisionOut]
    risks: list[RiskOut]
    action_items: list[ActionItemOut]


class SummaryOutput(BaseModel):
    summary: str


# ---- reading the meeting -------------------------------------------------------------


@dataclass
class Segment:
    id: int
    seq: int
    speaker: str  # as shown to the model
    label: str | None
    user_id: uuid.UUID | None  # the track owner (live) or the mapped participant (upload)
    text: str


@dataclass
class MeetingInput:
    recording_id: uuid.UUID
    organization_id: uuid.UUID
    meeting_id: uuid.UUID
    participants: list[Participant]
    segments: list[Segment]


def _load(conn: Connection, job_id: uuid.UUID) -> MeetingInput:
    rec = conn.execute(
        text(
            "SELECT r.id, r.organization_id, r.meeting_id FROM processing_jobs j "
            "JOIN recordings r ON r.id = j.recording_id WHERE j.id = :job_id"
        ),
        {"job_id": job_id},
    ).one()
    where = {"m": rec.meeting_id, "org": rec.organization_id}
    people = conn.execute(
        text(
            "SELECT u.id, u.name, u.role FROM meeting_participants p "
            "JOIN users u ON u.id = p.user_id AND u.organization_id = p.organization_id "
            "WHERE p.meeting_id = :m AND p.organization_id = :org AND u.status = 'ACTIVE' "
            "ORDER BY u.name"
        ),
        where,
    ).all()
    participants = [Participant(p.id, p.name, str(p.role)) for p in people]
    names = {p.user_id: p for p in participants}
    mapped = dict(
        conn.execute(
            text(
                "SELECT speaker_label, user_id FROM speaker_mappings "
                "WHERE meeting_id = :m AND organization_id = :org AND user_id IS NOT NULL"
            ),
            where,
        ).all()
    )
    rows = conn.execute(
        text(
            "SELECT id, seq, speaker_label, speaker_user_id, text FROM transcript_segments "
            "WHERE meeting_id = :m AND organization_id = :org ORDER BY seq"
        ),
        where,
    ).all()
    segments = []
    for row in rows:
        user_id = row.speaker_user_id or mapped.get(row.speaker_label)
        person = names.get(user_id)
        speaker = (
            f"{person.name} ({person.role.replace('_', ' ').title()})"
            if person
            else (row.speaker_label or "Unknown")
        )
        segments.append(Segment(row.id, row.seq, speaker, row.speaker_label, user_id, row.text))
    return MeetingInput(rec.id, rec.organization_id, rec.meeting_id, participants, segments)


# ---- talking to the model --------------------------------------------------------------


def _parts(segments: list[Segment], max_chars: int) -> list[list[Segment]]:
    """Consecutive parts of at most max_chars of transcript each (FR-MA-08)."""
    parts: list[list[Segment]] = [[]]
    size = 0
    for seg in segments:
        line = len(seg.text) + len(seg.speaker) + 10
        if parts[-1] and size + line > max_chars:
            parts.append([])
            size = 0
        parts[-1].append(seg)
        size += line
    return parts


def _content(meeting: MeetingInput, part: list[Segment], number: int, total: int) -> str:
    people = "\n".join(
        f"- {p.name} ({p.role.replace('_', ' ').title()})" for p in meeting.participants
    )
    header = f"Part {number} of {total} of the meeting.\n" if total > 1 else ""
    lines = "\n".join(f"[{s.seq}] {s.speaker}: {s.text}" for s in part)
    return f"{header}Participants:\n{people or '- (none listed)'}\n\nTranscript:\n{lines}"


class Asker:
    """Sends one request, retrying service errors (FR-MA-12) and invalid output
    (FR-MA-06)."""

    def __init__(self, model: LanguageModel, sleep: Callable[[float], None] = time.sleep):
        self.model = model
        self._sleep = sleep
        self.requests = 0

    def _call(self, instructions: str, content: str, schema: dict) -> str:
        for retry in range(SERVICE_RETRIES + 1):
            try:
                self.requests += 1
                return self.model.complete_json(instructions, content, schema)
            except LanguageModelError as exc:
                if retry == SERVICE_RETRIES:
                    raise StageError(
                        f"Language model unavailable: {exc}",
                        "The analysis service is not available right now. Try again later.",
                    ) from exc
                self._sleep(5 * 2**retry)  # 5, 10, 20 seconds
        raise AssertionError("unreachable")

    def ask(self, instructions: str, content: str, shape: type[BaseModel]):
        schema = shape.model_json_schema()
        for _attempt in range(FORMAT_ATTEMPTS):
            answer = self._call(instructions, content, schema)
            try:
                return shape.model_validate_json(answer)
            except ValidationError:
                continue
        raise StageError(
            f"The language model did not return valid {shape.__name__} JSON "
            f"after {FORMAT_ATTEMPTS} attempts",
            "The analysis could not be completed. Try again later.",
        )


def analyse(meeting: MeetingInput, asker: Asker, *, max_chars: int) -> AnalysisOutput:
    """Ask for each part, then combine: the lists are joined; several part summaries
    are combined into one by one more request."""
    instructions = PROMPT_FILE.read_text(encoding="utf-8")
    parts = _parts(meeting.segments, max_chars)
    results = [
        asker.ask(instructions, _content(meeting, part, i, len(parts)), AnalysisOutput)
        for i, part in enumerate(parts, start=1)
    ]
    summary = results[0].summary
    if len(results) > 1:
        joined = "\n\n".join(f"Part {i}: {r.summary}" for i, r in enumerate(results, start=1))
        summary = asker.ask(COMBINE_INSTRUCTIONS, joined, SummaryOutput).summary
    return AnalysisOutput(
        summary=summary,
        decisions=[d for r in results for d in r.decisions],
        risks=[k for r in results for k in r.risks],
        action_items=[a for r in results for a in r.action_items],
    )


# ---- saving ------------------------------------------------------------------------------


def _cited(seq_numbers: list[int], by_seq: dict[int, Segment]) -> list[Segment]:
    """The cited segments that exist, each once, in transcript order."""
    return [by_seq[n] for n in sorted(set(seq_numbers)) if n in by_seq]


def _due(value: str | None) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def _sources(conn: Connection, org_id, item_type: str, item_id, cited: list[Segment]) -> None:
    conn.execute(
        text(
            "INSERT INTO source_refs (organization_id, item_type, item_id, segment_id) "
            "VALUES (:org, :type, :item, :segment)"
        ),
        [{"org": org_id, "type": item_type, "item": item_id, "segment": s.id} for s in cited],
    )


def _save(conn: Connection, meeting: MeetingInput, result: AnalysisOutput, model: LanguageModel):
    org, meeting_id = meeting.organization_id, meeting.meeting_id
    where = {"m": meeting_id, "org": org}
    by_seq = {s.seq: s for s in meeting.segments}
    speaker_users = {s.speaker: s.user_id for s in meeting.segments if s.user_id}
    speaker_users |= {s.label: s.user_id for s in meeting.segments if s.label and s.user_id}

    # FR-MA-09: the earlier run stays stored but is no longer the current one, and the
    # suggested tasks nobody reviewed are replaced. Approved and rejected tasks stay,
    # and so do suggestions a reviewer already edited (EP-29): their wording is the
    # reviewer's, not the model's.
    run = conn.execute(
        text(
            "SELECT coalesce(max(run_number), 0) + 1 FROM analysis_results "
            "WHERE meeting_id = :m AND organization_id = :org"
        ),
        where,
    ).scalar_one()
    conn.execute(
        text(
            "UPDATE analysis_results SET is_current = false "
            "WHERE meeting_id = :m AND organization_id = :org"
        ),
        where,
    )
    # Lock the rows first, so a reviewer cannot approve or edit one of them between
    # this check and the delete; then delete exactly these ids.
    unreviewed = list(
        conn.execute(
            text(
                "SELECT id FROM tasks t WHERE t.meeting_id = :m AND t.organization_id = :org "
                "AND t.status = 'SUGGESTED' AND t.origin = 'SYSTEM' "
                "AND NOT EXISTS (SELECT 1 FROM task_history h WHERE h.task_id = t.id "
                "AND h.organization_id = t.organization_id AND h.action = 'EDITED') "
                "FOR UPDATE"
            ),
            where,
        ).scalars()
    )
    if unreviewed:
        ids = {"org": org, "ids": unreviewed}
        conn.execute(
            text(
                "DELETE FROM source_refs WHERE item_type = 'TASK' AND organization_id = :org "
                "AND item_id = ANY(:ids)"
            ),
            ids,
        )
        conn.execute(
            text("DELETE FROM task_history WHERE organization_id = :org AND task_id = ANY(:ids)"),
            ids,
        )
        conn.execute(text("DELETE FROM tasks WHERE organization_id = :org AND id = ANY(:ids)"), ids)

    analysis_id = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO analysis_results (id, organization_id, meeting_id, run_number, "
            "is_current, summary, language, model_name, model_version, prompt_version, "
            "created_at) VALUES (:id, :org, :m, :run, true, :summary, 'en', :name, :version, "
            ":prompt, now())"
        ),
        {
            **where,
            "id": analysis_id,
            "run": run,
            "summary": result.summary.strip(),
            "name": model.name[:100],
            "version": model.version()[:100],
            "prompt": PROMPT_VERSION,
        },
    )

    for decision in result.decisions:
        cited = _cited(decision.segments, by_seq)
        if not cited:
            continue  # no real source: not shown (the model may have invented it)
        item = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO decisions (id, organization_id, analysis_id, statement) "
                "VALUES (:id, :org, :analysis, :statement)"
            ),
            {"id": item, "org": org, "analysis": analysis_id, "statement": decision.statement},
        )
        _sources(conn, org, "DECISION", item, cited)

    for risk in result.risks:
        cited = _cited(risk.segments, by_seq)
        if not cited:
            continue
        item = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO risks (id, organization_id, analysis_id, description, "
                "raised_by_label) VALUES (:id, :org, :analysis, :description, :label)"
            ),
            {
                "id": item,
                "org": org,
                "analysis": analysis_id,
                "description": risk.description,
                "label": cited[0].label,  # FR-MA-04: who raised it, from the transcript
            },
        )
        _sources(conn, org, "RISK", item, cited)

    tasks = 0
    for action in result.action_items:
        cited = _cited(action.segments, by_seq)
        if not cited:
            continue
        owner = suggest_owner(
            named_person=action.named_person,
            speaker=action.speaker,
            speaker_users=speaker_users,
            participants=meeting.participants,
            passage=cited[0].text,
        )
        item = uuid.uuid4()
        conn.execute(
            text(
                "INSERT INTO tasks (id, organization_id, meeting_id, analysis_id, title, "
                "description, owner_id, suggested_owner_id, owner_reason, owner_candidates, "
                "owner_needed, due_date, status, origin, created_at, updated_at) VALUES "
                "(:id, :org, :m, :analysis, :title, :description, :owner, :owner, :reason, "
                "CAST(:candidates AS jsonb), :needed, :due, 'SUGGESTED', 'SYSTEM', now(), now())"
            ),
            {
                **where,
                "id": item,
                "analysis": analysis_id,
                "title": action.title.strip()[:200],
                "description": action.description.strip(),
                "owner": owner.owner_id,
                "reason": owner.reason,
                "candidates": json.dumps([str(c) for c in owner.candidates]),
                "needed": owner.owner_needed,
                "due": _due(action.due_date),
            },
        )
        _sources(conn, org, "TASK", item, cited)
        tasks += 1
    return run, tasks


def run_analysis_stage(
    engine: Engine,
    job_id: uuid.UUID,
    *,
    model: LanguageModel,
    max_chars: int,
    sleep: Callable[[float], None] = time.sleep,
) -> None:
    """Run the stage for a job that start_job has just set RUNNING."""
    with engine.begin() as conn:
        meeting = _load(conn, job_id)
    if not meeting.segments:
        raise StageError("The meeting has no transcript", "There is no transcript to analyse.")

    asker = Asker(model, sleep)
    clock = time.monotonic()
    result = analyse(meeting, asker, max_chars=max_chars)
    seconds = round(time.monotonic() - clock, 1)

    with engine.begin() as conn:
        run, tasks = _save(conn, meeting, result, model)
        conn.execute(
            text(
                "UPDATE processing_jobs SET state = 'SUCCEEDED', finished_at = now(), "
                "model_info = CAST(:info AS jsonb), timings = CAST(:timings AS jsonb) "
                "WHERE id = :job_id"
            ),
            {
                "info": json.dumps(
                    {
                        "model": model.name,
                        "version": model.version(),
                        "prompt": PROMPT_VERSION,
                        "run": run,
                        "requests": asker.requests,
                        "tasks": tasks,
                    }
                ),
                "timings": json.dumps({"analyseSeconds": seconds}),
                "job_id": job_id,
            },
        )
        conn.execute(
            # processed_at: the first successful processing starts the retention
            # period (BR-16); a re-run does not restart it.
            text(
                "UPDATE recordings SET status = 'READY', "
                "processed_at = COALESCE(processed_at, now()) WHERE id = :id"
            ),
            {"id": meeting.recording_id},
        )
        notify.notify_organizer(conn, meeting.recording_id, "PROCESSING_FINISHED", notify.FINISHED)
        if tasks:
            notify.notify_organizer(
                conn, meeting.recording_id, "REVIEW_WAITING", notify.REVIEW_WAITING
            )
