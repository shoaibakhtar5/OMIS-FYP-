"""Labelling transcript segments with speakers (FR-SP-04): no database, no models."""

from worker.adapters.speech import SpeakerTurn, TextSegment
from worker.pipeline.merge import assign_speakers, renumber


def _seg(start, end):
    return TextSegment(start, end, f"text {start}")


def test_speakers_are_named_in_the_order_they_first_speak():
    turns = renumber([SpeakerTurn(5, 9, "SPEAKER_07"), SpeakerTurn(0, 4, "SPEAKER_03")])
    assert [(t.start, t.label) for t in turns] == [(5, "SPEAKER_01"), (0, "SPEAKER_00")]


def test_a_segment_belongs_to_the_speaker_who_talks_longest_in_it():
    turns = [SpeakerTurn(0, 3, "SPEAKER_00"), SpeakerTurn(3, 10, "SPEAKER_01")]
    result = assign_speakers([_seg(0, 2.5), _seg(2, 8)], turns)
    assert [r.label for r in result] == ["SPEAKER_00", "SPEAKER_01"]
    assert [r.is_overlap for r in result] == [False, False]


def test_a_segment_without_any_turn_takes_the_nearest_speaker():
    turns = [SpeakerTurn(0, 2, "SPEAKER_00"), SpeakerTurn(10, 12, "SPEAKER_01")]
    assert assign_speakers([_seg(8, 9)], turns)[0].label == "SPEAKER_01"
    assert assign_speakers([_seg(1, 2)], [])[0].label == "SPEAKER_00"


def test_two_speakers_talking_together_marks_the_segment_as_overlap():
    turns = [SpeakerTurn(0, 5, "SPEAKER_00"), SpeakerTurn(4, 8, "SPEAKER_01")]
    long_overlap = assign_speakers([_seg(3, 6)], turns)[0]
    assert long_overlap.is_overlap
    short = [SpeakerTurn(0, 5, "SPEAKER_00"), SpeakerTurn(4.8, 8, "SPEAKER_01")]
    assert not assign_speakers([_seg(3, 6)], short)[0].is_overlap  # under 0.5 s
