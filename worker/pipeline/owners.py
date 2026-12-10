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


def _words(text: str) -> list[str]:
    return text.casefold().replace(".", " ").split()


def match_name(name: str | None, participants: list[Participant]) -> list[Participant]:
    """Participants a spoken name may refer to: the exact full name first; otherwise
    everyone sharing a word with it ("Ali" matches "Ali Khan" and "Ali Raza")."""
    words = _words(name or "")
    if not words:
        return []
    exact = [p for p in participants if _words(p.name) == words]
    if exact:
        return exact
    return [p for p in participants if set(words) & set(_words(p.name))]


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
    by_id = {p.user_id: p for p in participants}

    for spoken, why in ((named_person, "Named in the statement"), (speaker, None)):
        if not spoken:
            continue
        if why is None and speaker_users.get(spoken) in by_id:
            return OwnerSuggestion(
                owner_id=speaker_users[spoken],
                reason=f"Made or received the commitment: {quote}",
            )
        found = match_name(spoken, participants)
        if len(found) == 1:
            reason = why or "Made or received the commitment"
            return OwnerSuggestion(owner_id=found[0].user_id, reason=f"{reason}: {quote}")
        if len(found) > 1:
            return OwnerSuggestion(
                candidates=[p.user_id for p in found],
                reason=f'"{spoken}" matches more than one participant: {quote}',
            )
    return OwnerSuggestion()
