"""Suggest a task owner from what the model reported (FR-TM-02 to FR-TM-04).

The model never chooses an owner: it only reports the speaker of the commitment and
any person named in it. This code matches those names to the meeting's active
participants. One match is suggested, with the reason; several matches leave the
owner empty and list the candidates; no match leaves the owner empty ("Owner needed").
"""

import uuid
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Participant:
    user_id: uuid.UUID
    name: str
    role: str


@dataclass
class OwnerSuggestion:
    owner_id: uuid.UUID | None = None
    candidates: list[uuid.UUID] = field(default_factory=list)
    reason: str | None = None

    @property
    def owner_needed(self) -> bool:
        return self.owner_id is None


# Words the model may give as the "named person" that name nobody: the speaker
# ("I will do it") or no one in particular. They count as no name.
NOT_A_NAME = {"i", "me", "myself", "we", "us", "you", "he", "she", "they", "him", "her", "them"}


def _words(text: str) -> list[str]:
    return text.casefold().replace(".", " ").split()


def _is_a_name(spoken: str | None) -> bool:
    words = _words(spoken or "")
    return bool(words) and not set(words) <= NOT_A_NAME


def match_name(name: str | None, participants: list[Participant]) -> list[Participant]:
    """Participants a spoken name may refer to.

    The exact full name wins. Otherwise every word of the spoken name must be in the
    participant's name: "Ali" matches "Ali Khan" and "Ali Raza", but "Ali Khan" does
    not match "Ahmed Khan" just because both are called Khan.
    """
    words = _words(name or "")
    if not words:
        return []
    exact = [p for p in participants if _words(p.name) == words]
    if exact:
        return exact
    return [p for p in participants if set(words) <= set(_words(p.name))]


def _from_name(spoken: str, participants: list[Participant], reason: str, quote: str):
    found = match_name(spoken, participants)
    if len(found) == 1:
        return OwnerSuggestion(owner_id=found[0].user_id, reason=f"{reason}: {quote}")
    if len(found) > 1:
        return OwnerSuggestion(
            candidates=[p.user_id for p in found],
            reason=f'"{spoken}" matches more than one participant: {quote}',
        )
    return None


def suggest_owner(
    *,
    named_person: str | None,
    speaker: str | None,
    speaker_users: dict[str, uuid.UUID],
    participants: list[Participant],
    passage: str,
) -> OwnerSuggestion:
    """speaker_users: speaker label -> participant, for speakers the organizer mapped
    (uploads) or the track owner (live meetings)."""
    quote = f'"{passage[:200]}"'

    # 1. Someone is named as responsible: only that person may be suggested. If the
    #    name matches no participant, the owner stays empty; it is not handed to the
    #    speaker, who did not take the task on.
    if _is_a_name(named_person):
        found = _from_name(named_person, participants, "Named in the statement", quote)
        return found or OwnerSuggestion(
            reason=f'"{named_person}" is not a participant of this meeting: {quote}'
        )

    # 2. Nobody named: the speaker who made or received the commitment.
    if not speaker:
        return OwnerSuggestion()
    participant_ids = {p.user_id for p in participants}
    if speaker_users.get(speaker) in participant_ids:
        return OwnerSuggestion(
            owner_id=speaker_users[speaker],
            reason=f"Made or received the commitment: {quote}",
        )
    return _from_name(speaker, participants, "Made or received the commitment", quote) or (
        OwnerSuggestion()
    )
