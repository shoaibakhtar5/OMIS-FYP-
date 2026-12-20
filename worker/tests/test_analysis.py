"""The ANALYZE stage with a fake language model (FR-MA-01 to 13, FR-TM-01 to 04).

No model or network is needed: FakeModel returns scripted answers and records what
it was sent.
"""

import json
import uuid

import pytest
from sqlalchemy import text

from worker.adapters.llm import LanguageModel, LanguageModelError
from worker.pipeline.analysis import PROMPT_VERSION
from worker.pipeline.owners import Participant, match_name, suggest_owner
from worker.pipeline.tasks import run_processing_job
from worker.tests.test_jobs import _SavepointEngine

ORG = uuid.uuid4()
ORGANIZER = uuid.uuid4()
ALI, ALI_RAZA, SARA = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
PEOPLE = [
    (ALI, "Ali Khan", "PROJECT_MANAGER"),
    (ALI_RAZA, "Ali Raza", "EMPLOYEE"),
    (SARA, "Sara Ahmed", "EMPLOYEE"),
]
LINES = [
    ("SPEAKER_00", "We will launch the portal on Monday."),
    ("SPEAKER_01", "The payment server is still not stable."),
    ("SPEAKER_01", "I will fix the payment server by 15 January."),
    ("SPEAKER_00", "Ali, please update the release notes."),
]


class FakeModel(LanguageModel):
    name = "fake-llm"

    def __init__(self, answers) -> None:
        self.answers = list(answers)
        self.sent: list[tuple[str, str]] = []

    def complete_json(self, instructions: str, content: str, schema: dict) -> str:
        self.sent.append((instructions, content))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, str) else json.dumps(answer)

    def version(self) -> str:
        return "1.0"


def _answer(**overrides) -> dict:
    answer = {
        "summary": "The team planned the portal launch.",
        "decisions": [
            {"statement": "Launch on Monday.", "segments": [1]},
            {"statement": "Invented decision.", "segments": [99]},  # no such segment
        ],
        "risks": [{"description": "The payment server is unstable.", "segments": [2]}],
        "action_items": [
            {
                "title": "Fix the payment server",
                "description": "Make it stable before launch.",
                "speaker": "Sara Ahmed (Employee)",
                "named_person": None,
                "due_date": "2027-01-15",
                "segments": [3],
            },
            {
                "title": "Update the release notes",
                "speaker": "SPEAKER_00",
                "named_person": "Ali",  # Ali Khan or Ali Raza
                "due_date": "next week",  # not a date: dropped
                "segments": [4],
            },
        ],
    }
    answer.update(overrides)
    return answer


def _meeting(conn, *, lines=LINES):
    meeting, recording, job = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO meetings (id, organization_id, organizer_id, language) "
            "VALUES (:m, :org, :organizer, 'en')"
        ),
        {"m": meeting, "org": ORG, "organizer": ORGANIZER},
    )
    conn.execute(
        text(
            "INSERT INTO recordings (id, organization_id, meeting_id, source, status) "
            "VALUES (:r, :org, :m, 'UPLOAD', 'ANALYZING')"
        ),
        {"r": recording, "org": ORG, "m": meeting},
    )
    conn.execute(
        text(
            "INSERT INTO processing_jobs (id, recording_id, stage, state) "
            "VALUES (:j, :r, 'ANALYZE', 'QUEUED')"
        ),
        {"j": job, "r": recording},
    )
    for user_id, name, role in PEOPLE:
        conn.execute(
            text(
                "INSERT INTO users (id, organization_id, name, role, status) "
                "VALUES (:id, :org, :name, :role, 'ACTIVE') ON CONFLICT DO NOTHING"
            ),
            {"id": user_id, "org": ORG, "name": name, "role": role},
        )
        conn.execute(
            text(
                "INSERT INTO meeting_participants (meeting_id, user_id, organization_id) "
                "VALUES (:m, :u, :org)"
            ),
            {"m": meeting, "u": user_id, "org": ORG},
        )
    for label, user_id in (("SPEAKER_00", ALI), ("SPEAKER_01", SARA)):
        conn.execute(
            text(
                "INSERT INTO speaker_mappings (meeting_id, speaker_label, organization_id, "
                "user_id, confirmed) VALUES (:m, :label, :org, :u, true)"
            ),
            {"m": meeting, "label": label, "org": ORG, "u": user_id},
        )
    for seq, (label, words) in enumerate(lines, start=1):
        conn.execute(
            text(
                "INSERT INTO transcript_segments (organization_id, meeting_id, seq, "
                "speaker_label, start_ms, end_ms, text, is_overlap) "
                "VALUES (:org, :m, :seq, :label, :start, :end, :text, false)"
            ),
            {
                "org": ORG,
                "m": meeting,
                "seq": seq,
                "label": label,
                "start": seq * 1000,
                "end": seq * 1000 + 900,
                "text": words,
            },
        )
    return meeting, recording, job


def _run(conn, job, model, sleeps=None):
    return run_processing_job(
        _SavepointEngine(conn),
        str(job),
        language_model=model,
        sleep=(sleeps.append if sleeps is not None else lambda _s: None),
    )


def _one(conn, sql, **params):
    return conn.execute(text(sql), params).one()


def _all(conn, sql, **params):
    return conn.execute(text(sql), params).all()


def test_the_analysis_is_saved_with_sources_and_suggested_tasks(conn):
    meeting, recording, job = _meeting(conn)
    model = FakeModel([_answer()])

    assert _run(conn, job, model) == "succeeded"

    # FR-MA-13: names and roles with the transcript; nothing else about the people.
    _instructions, sent = model.sent[0]
    assert "- Ali Khan (Project Manager)" in sent
    assert "[1] Ali Khan (Project Manager): We will launch the portal on Monday." in sent
    assert "@" not in sent
    assert _one(conn, "SELECT status FROM recordings").status == "READY"
    job_row = _one(conn, "SELECT state, model_info FROM processing_jobs")
    assert job_row.state == "SUCCEEDED" and job_row.model_info["prompt"] == PROMPT_VERSION
    analysis = _one(conn, "SELECT * FROM analysis_results")
    assert (analysis.run_number, analysis.is_current, analysis.model_name) == (1, True, "fake-llm")
    assert (analysis.model_version, analysis.prompt_version) == ("1.0", PROMPT_VERSION)

    # The decision citing a segment that does not exist is dropped.
    assert [d.statement for d in _all(conn, "SELECT statement FROM decisions")] == [
        "Launch on Monday."
    ]
    assert _one(conn, "SELECT raised_by_label FROM risks").raised_by_label == "SPEAKER_01"
    sources = _all(conn, "SELECT item_type, count(*) AS n FROM source_refs GROUP BY item_type")
    assert dict(sources) == {"DECISION": 1, "RISK": 1, "TASK": 2}

    tasks = {t.title: t for t in _all(conn, "SELECT * FROM tasks WHERE meeting_id = :m", m=meeting)}
    fix = tasks["Fix the payment server"]
    assert (fix.status, fix.origin, fix.owner_id, fix.owner_needed) == (
        "SUGGESTED",
        "SYSTEM",
        SARA,
        False,
    )
    assert str(fix.due_date) == "2027-01-15"
    assert "I will fix the payment server" in fix.owner_reason  # FR-TM-04: the passage
    notes = tasks["Update the release notes"]
    assert (notes.owner_id, notes.owner_needed, notes.due_date) == (None, True, None)
    assert sorted(notes.owner_candidates) == sorted([str(ALI), str(ALI_RAZA)])


def test_invalid_output_is_requested_again_up_to_two_more_times(conn):
    _meeting_id, _rec, job = _meeting(conn)
    model = FakeModel(["not json", {"summary": "missing lists"}, _answer()])
    assert _run(conn, job, model) == "succeeded"
    assert len(model.sent) == 3

    _meeting_id, _rec, job = _meeting(conn)
    model = FakeModel(["not json"] * 3)
    assert _run(conn, job, model) == "failed"
    failed = _one(
        conn,
        "SELECT status, failed_stage, error_message FROM recordings "
        "WHERE id = (SELECT recording_id FROM processing_jobs WHERE id = :j)",
        j=job,
    )
    assert (failed.status, failed.failed_stage) == ("FAILED", "analyze")
    assert "could not be completed" in failed.error_message


def test_service_errors_are_retried_three_times_with_a_growing_delay(conn):
    _meeting_id, _rec, job = _meeting(conn)
    down = LanguageModelError("timed out")
    sleeps: list[float] = []
    assert _run(conn, job, FakeModel([down, down, down, _answer()]), sleeps) == "succeeded"
    assert sleeps == [5, 10, 20]

    _meeting_id, _rec, job = _meeting(conn)
    assert _run(conn, job, FakeModel([down] * 4)) == "failed"
    message = _one(conn, "SELECT error_message FROM recordings WHERE status = 'FAILED'")
    assert "not available right now" in message.error_message


def test_a_new_run_replaces_only_the_unreviewed_suggestions(conn):
    meeting, _rec, job = _meeting(conn)
    assert _run(conn, job, FakeModel([_answer()])) == "succeeded"
    approved = _one(conn, "SELECT id FROM tasks WHERE title = 'Fix the payment server'").id
    conn.execute(text("UPDATE tasks SET status = 'APPROVED' WHERE id = :id"), {"id": approved})
    # FR-MA-09: run again (as after correcting the speaker mapping).
    rerun = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO processing_jobs (id, recording_id, stage, state) "
            "SELECT :j, recording_id, 'ANALYZE', 'QUEUED' FROM processing_jobs WHERE id = :old"
        ),
        {"j": rerun, "old": job},
    )
    second = _answer(action_items=[], summary="Second run.")

    assert _run(conn, rerun, FakeModel([second])) == "succeeded"

    runs = _all(
        conn, "SELECT run_number, is_current, summary FROM analysis_results ORDER BY run_number"
    )
    assert [(r.run_number, r.is_current) for r in runs] == [(1, False), (2, True)]
    titles = _all(conn, "SELECT title, status FROM tasks WHERE meeting_id = :m", m=meeting)
    assert titles == [("Fix the payment server", "APPROVED")]  # the reviewed one stays
    task_sources = _all(conn, "SELECT item_id FROM source_refs WHERE item_type = 'TASK'")
    assert [s.item_id for s in task_sources] == [approved]


def _rerun_job(conn, job):
    rerun = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO processing_jobs (id, recording_id, stage, state) "
            "SELECT :j, recording_id, 'ANALYZE', 'QUEUED' FROM processing_jobs WHERE id = :old"
        ),
        {"j": rerun, "old": job},
    )
    return rerun


def test_a_new_run_keeps_a_suggestion_the_reviewer_edited(conn):
    """EP-29: an edited suggestion carries the reviewer's wording; a re-run must not
    throw it away and bring back the model's text."""
    meeting, _rec, job = _meeting(conn)
    assert _run(conn, job, FakeModel([_answer()])) == "succeeded"
    edited = _one(conn, "SELECT id FROM tasks WHERE title = 'Update the release notes'").id
    conn.execute(
        text("UPDATE tasks SET title = 'Update the release notes for 2.0' WHERE id = :id"),
        {"id": edited},
    )
    conn.execute(
        text(
            "INSERT INTO task_history (organization_id, task_id, action) "
            "VALUES (:org, :id, 'EDITED')"
        ),
        {"org": ORG, "id": edited},
    )

    rerun = _rerun_job(conn, job)
    assert _run(conn, rerun, FakeModel([_answer(action_items=[])])) == "succeeded"

    titles = _all(conn, "SELECT title FROM tasks WHERE meeting_id = :m", m=meeting)
    assert titles == [("Update the release notes for 2.0",)]  # the unedited one was replaced
    assert _all(conn, "SELECT action FROM task_history WHERE task_id = :id", id=edited) == [
        ("EDITED",)
    ]


def test_a_failed_rerun_keeps_the_meeting_ready_with_its_analysis(conn):
    """FR-MA-09: when the model is down during a re-run, the earlier analysis stays
    visible; the error is kept on the job, not shown as a failed meeting."""
    _meeting_id, recording, job = _meeting(conn)
    assert _run(conn, job, FakeModel([_answer()])) == "succeeded"
    rerun = _rerun_job(conn, job)
    down = LanguageModelError("connection refused")

    assert _run(conn, rerun, FakeModel([down] * 4)) == "failed"

    rec = _one(
        conn,
        "SELECT status, failed_stage, error_message FROM recordings WHERE id = :r",
        r=recording,
    )
    assert tuple(rec) == ("READY", None, None)
    assert _one(conn, "SELECT state FROM processing_jobs WHERE id = :j", j=rerun).state == (
        "FAILED"
    )
    current = _all(conn, "SELECT run_number FROM analysis_results WHERE is_current")
    assert current == [(1,)]


def _notifications(conn):
    return _all(conn, "SELECT user_id, type, message, meeting_id FROM notifications ORDER BY type")


def test_the_organizer_is_told_the_meeting_is_ready_and_tasks_wait(conn):
    """FR-NT-01 and UC-16 step 4; the messages carry no meeting content (FR-NT-04)."""
    meeting_id, _rec, job = _meeting(conn)

    assert _run(conn, job, FakeModel([_answer()])) == "succeeded"

    assert _notifications(conn) == [
        (ORGANIZER, "PROCESSING_FINISHED", "A recording has finished processing.", meeting_id),
        (ORGANIZER, "REVIEW_WAITING", "Tasks are waiting for your review.", meeting_id),
    ]


def test_no_review_notification_without_suggested_tasks(conn):
    _meeting_id, _rec, job = _meeting(conn)

    assert _run(conn, job, FakeModel([_answer(action_items=[])])) == "succeeded"

    assert [n.type for n in _notifications(conn)] == ["PROCESSING_FINISHED"]


def test_the_first_success_starts_the_retention_period(conn):
    """BR-16: processed_at is set once; a re-run does not restart the period."""
    _meeting_id, recording, job = _meeting(conn)
    _run(conn, job, FakeModel([_answer()]))
    sql = "SELECT processed_at FROM recordings WHERE id = :r"
    first = _one(conn, sql, r=recording).processed_at
    assert first is not None
    conn.execute(text("UPDATE recordings SET processed_at = processed_at - interval '1 day'"))

    _run(conn, _rerun_job(conn, job), FakeModel([_answer()]))

    assert _one(conn, sql, r=recording).processed_at < first


def test_a_failed_rerun_tells_the_organizer(conn):
    _meeting_id, _rec, job = _meeting(conn)
    _run(conn, job, FakeModel([_answer()]))
    conn.execute(text("DELETE FROM notifications"))
    rerun = _rerun_job(conn, job)

    _run(conn, rerun, FakeModel([LanguageModelError("connection refused")] * 4))

    assert [(n.type, n.message) for n in _notifications(conn)] == [
        ("PROCESSING_FINISHED", "A recording could not be processed.")
    ]


def test_a_long_transcript_is_analysed_in_parts_and_combined(conn, monkeypatch):
    lines = [("SPEAKER_00", f"Point number {i} about the launch plan.") for i in range(1, 21)]
    _meeting_id, _rec, job = _meeting(conn, lines=lines)
    monkeypatch.setattr(
        "worker.pipeline.tasks.get_worker_settings",
        lambda: type("S", (), {"llm_part_chars": 1000})(),
    )
    part = _answer(decisions=[], risks=[], action_items=[])
    model = FakeModel([part, part, {"summary": "One combined summary."}])

    assert _run(conn, job, model) == "succeeded"

    assert len(model.sent) == 3
    assert model.sent[0][1].startswith("Part 1 of 2")
    assert _one(conn, "SELECT summary FROM analysis_results").summary == "One combined summary."


def test_a_live_meeting_risk_links_the_track_owner_segment(conn):
    """Live segments have the track owner's user and no speaker label. The risk then
    stores no label; the endpoint (EP-26) names the user of its first cited segment."""
    _meeting_id, _rec, job = _meeting(conn)
    conn.execute(
        text(
            "UPDATE transcript_segments SET speaker_user_id = CASE speaker_label "
            "WHEN 'SPEAKER_00' THEN CAST(:ali AS uuid) ELSE CAST(:sara AS uuid) END, "
            "speaker_label = NULL"
        ),
        {"ali": ALI, "sara": SARA},
    )
    conn.execute(text("DELETE FROM speaker_mappings"))

    assert _run(conn, job, FakeModel([_answer()])) == "succeeded"

    assert _one(conn, "SELECT raised_by_label FROM risks").raised_by_label is None
    first_cited = _one(
        conn,
        "SELECT ts.speaker_user_id FROM risks r "
        "JOIN source_refs s ON s.item_type = 'RISK' AND s.item_id = r.id "
        "JOIN transcript_segments ts ON ts.id = s.segment_id ORDER BY ts.seq LIMIT 1",
    )
    assert first_cited.speaker_user_id == SARA


def test_a_meeting_without_transcript_fails_clearly(conn):
    _meeting_id, _rec, job = _meeting(conn, lines=[])
    assert _run(conn, job, FakeModel([])) == "failed"
    assert _one(conn, "SELECT error_message FROM recordings").error_message == (
        "There is no transcript to analyse."
    )


# ---- owner matching (FR-TM-02, FR-TM-03) ---------------------------------------------

PARTICIPANTS = [Participant(uid, name, role) for uid, name, role in PEOPLE]


@pytest.mark.parametrize(
    ("spoken", "expected"),
    [
        ("Sara Ahmed", [SARA]),
        ("sara", [SARA]),
        ("Ali", [ALI, ALI_RAZA]),
        ("Ali Khan", [ALI]),  # the exact full name wins over the shared first name
        ("Bilal Khan", []),  # sharing only "Khan" with Ali Khan is not a match
        ("Ali Ahmed", []),  # every word must be in one participant's name
        ("Bilal", []),
        ("", []),
        # The way names are shown to the model, and titles said with a name.
        ("Ali Khan (Project Manager)", [ALI]),
        ("Mr. Ali", [ALI, ALI_RAZA]),
        ("Mr Khan", [ALI]),
        ("Ali bhai", [ALI, ALI_RAZA]),
        ("Ali Khan sahib", [ALI]),
        ("Sara, ", [SARA]),
        ("Sir", []),  # only a title names nobody in particular
    ],
)
def test_match_name(spoken, expected):
    assert [p.user_id for p in match_name(spoken, PARTICIPANTS)] == expected


def test_the_named_person_comes_before_the_speaker():
    found = suggest_owner(
        named_person="Sara",
        speaker="SPEAKER_00",
        speaker_users={"SPEAKER_00": ALI},
        participants=PARTICIPANTS,
        passage="Sara will send it.",
    )
    assert (found.owner_id, found.owner_needed) == (SARA, False)
    assert found.reason.startswith("Named in the statement")


def test_a_mapped_speaker_label_is_the_owner_when_nobody_is_named():
    found = suggest_owner(
        named_person=None,
        speaker="SPEAKER_00",
        speaker_users={"SPEAKER_00": ALI},
        participants=PARTICIPANTS,
        passage="I will do it.",
    )
    assert found.owner_id == ALI


def test_nobody_found_means_owner_needed_without_candidates():
    found = suggest_owner(
        named_person="Bilal",
        speaker="Unknown",
        speaker_users={},
        participants=PARTICIPANTS,
        passage="Someone should check.",
    )
    assert (found.owner_id, found.owner_needed, found.candidates) == (None, True, [])


def test_a_named_person_who_is_not_in_the_meeting_is_not_replaced_by_the_speaker():
    """Said by Ali: "Bilal should send the report": Bilal is not a participant,
    so the owner stays empty; Ali never took the task on."""
    found = suggest_owner(
        named_person="Bilal",
        speaker="SPEAKER_00",
        speaker_users={"SPEAKER_00": ALI},
        participants=PARTICIPANTS,
        passage="Bilal should send the report.",
    )
    assert (found.owner_id, found.owner_needed, found.candidates) == (None, True, [])
    assert found.reason.startswith('"Bilal" is not a participant')


def test_a_partial_name_does_not_pick_someone_else():
    found = suggest_owner(
        named_person="Ahmed Khan",  # not in the meeting; Ali Khan only shares "Khan"
        speaker="SPEAKER_01",
        speaker_users={"SPEAKER_01": SARA},
        participants=PARTICIPANTS,
        passage="Ahmed Khan will review it.",
    )
    assert found.owner_needed and found.owner_id is None


@pytest.mark.parametrize("pronoun", ["I", "me", "We", "null", "None", "unknown", "N/A"])
def test_a_pronoun_is_not_a_name_so_the_speaker_owns_it(pronoun):
    found = suggest_owner(
        named_person=pronoun,
        speaker="SPEAKER_00",
        speaker_users={"SPEAKER_00": ALI},
        participants=PARTICIPANTS,
        passage="I will do it.",
    )
    assert found.owner_id == ALI
