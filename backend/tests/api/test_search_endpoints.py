"""Search: EP-36 (FR-OM-01 to FR-OM-05, UC-21).

Covers what is searched, that only meetings the user may open are searched
(FR-OM-02, organization isolation), the filters, Urdu text (FR-OM-04), the order
and the excerpt (FR-OM-03), and the two-character rule (UC-21 2.b).
"""

from datetime import UTC, datetime, timedelta

from app.core.enums import AnalysisLanguage, TaskStatus
from app.models.content import AnalysisResult, Decision, Risk, TranscriptSegment
from app.services.search_service import excerpt
from tests.api import test_meetings_endpoints as meetings
from tests.api import test_task_endpoints as tasks
from tests.conftest import _create_org_and_admin

org = meetings.org  # one organization with a user of every role
_add_meeting = meetings._add_meeting
_add_task = tasks._add_task
_auth = meetings._auth

URL = "/api/v1/search"


def _analysis(db, meeting, *, summary="", decisions=(), risks=(), current=True, run=1):
    analysis = AnalysisResult(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        run_number=run,
        is_current=current,
        summary=summary,
        language=AnalysisLanguage.EN,
        model_name="test",
        model_version="1",
        prompt_version="1",
    )
    db.add(analysis)
    db.flush()
    for statement in decisions:
        db.add(
            Decision(
                organization_id=meeting.organization_id,
                analysis_id=analysis.id,
                statement=statement,
            )
        )
    for description in risks:
        db.add(
            Risk(
                organization_id=meeting.organization_id,
                analysis_id=analysis.id,
                description=description,
            )
        )
    db.flush()
    return analysis


def _passage(db, meeting, seq, text):
    segment = TranscriptSegment(
        organization_id=meeting.organization_id,
        meeting_id=meeting.id,
        seq=seq,
        speaker_label="SPEAKER_00",
        start_ms=seq * 1000,
        end_ms=seq * 1000 + 900,
        text=text,
        language="en",
        confidence=0.9,
        is_overlap=False,
    )
    db.add(segment)
    db.flush()
    return segment


def _search(client, token, **params):
    return client.get(URL, params=params, headers=_auth(token))


def _found(resp):
    assert resp.status_code == 200, resp.text
    return [(r["type"], r["id"]) for r in resp.json()]


def test_every_kind_of_record_is_searched(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting = _add_meeting(db, organization.id, pm.id, [], title="Budget review")
    analysis = _analysis(
        db,
        meeting,
        summary="The team agreed the budget.",
        decisions=["Freeze the budget until March."],
        risks=["The budget may run out."],
    )
    task = _add_task(db, meeting, status=TaskStatus.APPROVED, title="Send the budget sheet")
    passage = _passage(db, meeting, 1, "Let us look at the budget now.")
    decision = db.query(Decision).filter_by(analysis_id=analysis.id).one()
    risk = db.query(Risk).filter_by(analysis_id=analysis.id).one()

    found = _found(_search(client, token, q="budget"))

    assert sorted(found) == sorted(
        [
            ("MEETING", str(meeting.id)),
            ("DECISION", str(decision.id)),
            ("RISK", str(risk.id)),
            ("TASK", str(task.id)),
            ("TRANSCRIPT", str(passage.id)),
        ]
    )
    result = _search(client, token, q="freeze").json()[0]
    assert result == {
        "type": "DECISION",
        "id": str(decision.id),
        "meetingId": str(meeting.id),
        "meetingTitle": "Budget review",
        "meetingDate": result["meetingDate"],
        "excerpt": "Freeze the budget until March.",
    }
    # The summary is searched as part of its meeting.
    assert _found(_search(client, token, q="agreed")) == [("MEETING", str(meeting.id))]


def test_only_meetings_the_user_may_open_are_searched(client, db, org, settings):
    organization, people = org
    pm, pm_token = people["PROJECT_MANAGER"]
    employee, employee_token = people["EMPLOYEE"]
    _ceo_user, ceo_token = people["CEO"]
    invited = _add_meeting(db, organization.id, pm.id, [employee.id], title="Launch plan")
    private = _add_meeting(db, organization.id, pm.id, [], title="Launch salaries")
    other_org, other_ceo, _token, _ = _create_org_and_admin(db, settings)
    _add_meeting(db, other_org.id, other_ceo.id, [], title="Launch elsewhere")

    assert _found(_search(client, employee_token, q="launch")) == [("MEETING", str(invited.id))]
    assert len(_found(_search(client, pm_token, q="launch"))) == 2
    assert {i for _t, i in _found(_search(client, ceo_token, q="launch"))} == {
        str(invited.id),
        str(private.id),
    }  # the CEO sees every meeting of their own organization only
    resp = _search(client, people["SUPER_ADMIN"][1], q="launch")
    assert resp.status_code == 403  # BR-07


def test_suggested_tasks_and_old_analyses_are_not_searched(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting = _add_meeting(db, organization.id, pm.id, [])
    _add_task(db, meeting, status=TaskStatus.SUGGESTED, title="Order printer paper")
    _add_task(db, meeting, status=TaskStatus.REJECTED, title="Order more printer paper")
    _analysis(db, meeting, decisions=["Buy a printer."], current=False, run=1)

    assert _found(_search(client, token, q="printer")) == []


def test_the_filters_narrow_the_search(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    employee, _ = people["EMPLOYEE"]
    now = datetime.now(UTC)
    old = _add_meeting(
        db, organization.id, pm.id, [], title="Hiring round", start=now - timedelta(days=40)
    )
    new = _add_meeting(
        db,
        organization.id,
        pm.id,
        [employee.id],
        title="Hiring plan",
        start=now - timedelta(days=2),
    )
    passage = _passage(db, new, 1, "Hiring starts next week.")

    since = (now - timedelta(days=7)).isoformat()
    found = _found(_search(client, token, q="hiring", **{"from": since}))
    assert {i for _t, i in found} == {str(new.id), str(passage.id)}
    found = _found(_search(client, token, q="hiring", to=since))
    assert found == [("MEETING", str(old.id))]
    found = _found(_search(client, token, q="hiring", type="TRANSCRIPT"))
    assert found == [("TRANSCRIPT", str(passage.id))]
    found = _found(_search(client, token, q="hiring", type="MEETING", participantId=employee.id))
    assert found == [("MEETING", str(new.id))]
    assert _search(client, token, q="hiring", type="SUMMARY").status_code == 422


def test_urdu_and_mixed_text_are_found(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting = _add_meeting(db, organization.id, pm.id, [])
    passage = _passage(db, meeting, 1, "رپورٹ تیار ہے، report کل بھیج دیں")

    assert _found(_search(client, token, q="رپورٹ")) == [("TRANSCRIPT", str(passage.id))]
    assert _found(_search(client, token, q="report کل")) == [("TRANSCRIPT", str(passage.id))]


def test_every_word_must_match_and_better_matches_come_first(client, db, org):
    organization, people = org
    pm, token = people["PROJECT_MANAGER"]
    meeting = _add_meeting(db, organization.id, pm.id, [])
    once = _passage(db, meeting, 1, "The server is slow and the database too.")
    twice = _passage(db, meeting, 2, "Server down, restart the server.")
    _passage(db, meeting, 3, "The server is fine.")

    found = _found(_search(client, token, q="server", type="TRANSCRIPT"))
    assert found[0] == ("TRANSCRIPT", str(twice.id))  # relevance first
    found = _found(_search(client, token, q="server database"))
    assert found == [("TRANSCRIPT", str(once.id))]


def test_a_search_needs_two_characters(client, org):
    _org, people = org
    token = people["EMPLOYEE"][1]

    resp = _search(client, token, q=" a ")
    assert (resp.status_code, resp.json()["code"]) == (400, "QUERY_TOO_SHORT")
    assert _search(client, token).status_code == 422  # q is required
    assert _found(_search(client, token, q="!!")) == []  # no words: nothing matches


def test_the_excerpt_is_cut_around_the_first_match():
    text = "word " * 60 + "budget is here " + "word " * 60

    part = excerpt(text, ["Budget"])

    assert "budget is here" in part
    assert part.startswith("…") and part.endswith("…")
    assert len(part) <= 162
    assert excerpt("Short text.", ["text"]) == "Short text."
