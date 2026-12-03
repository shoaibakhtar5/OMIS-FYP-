"""Give each transcript segment a speaker label (uploads only, FR-SP-04).

Plain functions, no models and no database, so the rule is easy to test and to
explain: a segment belongs to the speaker who talks the longest during it.
"""

from dataclasses import dataclass

from worker.adapters.speech import SpeakerTurn, TextSegment

# A stretch where two speakers talk at the same time must be at least this long
# (seconds) for the segment to be marked as overlapping speech.
MIN_OVERLAP_SECONDS = 0.5


@dataclass(frozen=True)
class LabelledSegment:
    segment: TextSegment
    label: str
    is_overlap: bool


def _overlap(a_start: float, a_end: float, b_start: float, b_end: float) -> float:
    return max(0.0, min(a_end, b_end) - max(a_start, b_start))


def renumber(turns: list[SpeakerTurn]) -> list[SpeakerTurn]:
    """Name speakers SPEAKER_00, SPEAKER_01, ... in the order they first speak."""
    names: dict[str, str] = {}
    for turn in sorted(turns, key=lambda t: t.start):
        names.setdefault(turn.label, f"SPEAKER_{len(names):02d}")
    return [SpeakerTurn(t.start, t.end, names[t.label]) for t in turns]


def _talks_over(turns: list[SpeakerTurn], start: float, end: float) -> bool:
    """True if two different speakers talk at the same time inside [start, end]."""
    inside = [t for t in turns if _overlap(t.start, t.end, start, end) > 0]
    for i, a in enumerate(inside):
        for b in inside[i + 1 :]:
            if a.label == b.label:
                continue
            both = _overlap(max(a.start, start), min(a.end, end), b.start, b.end)
            if both >= MIN_OVERLAP_SECONDS:
                return True
    return False


def assign_speakers(segments: list[TextSegment], turns: list[SpeakerTurn]) -> list[LabelledSegment]:
    """Label every segment. turns must already be renumbered.

    A segment no turn overlaps (pyannote heard no voice there) gets the speaker of
    the nearest turn; with no turns at all, everything is SPEAKER_00.
    """
    result = []
    for seg in segments:
        talk: dict[str, float] = {}
        for turn in turns:
            seconds = _overlap(seg.start, seg.end, turn.start, turn.end)
            if seconds > 0:
                talk[turn.label] = talk.get(turn.label, 0.0) + seconds
        if talk:
            label = max(talk, key=lambda name: talk[name])
        elif turns:
            middle = (seg.start + seg.end) / 2
            label = min(turns, key=lambda t: abs((t.start + t.end) / 2 - middle)).label
        else:
            label = "SPEAKER_00"
        result.append(LabelledSegment(seg, label, _talks_over(turns, seg.start, seg.end)))
    return result
