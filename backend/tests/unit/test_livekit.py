"""Reading what LiveKit sends (backend/app/core/livekit.py).

The field formats were checked against LiveKit 1.14 on 21 December 2026:
- webhooks use camelCase and leave out default values, so a microphone track has
  no "type" (AUDIO is the default);
- server answers (ListParticipants) use snake_case and include "type".
"""

from datetime import UTC, datetime

from app.core.livekit import LiveKit, is_microphone


def test_a_microphone_is_recognised_with_or_without_its_type():
    assert is_microphone({"sid": "TR_1", "source": "MICROPHONE"})  # a webhook
    assert is_microphone({"sid": "TR_1", "type": "AUDIO", "source": "MICROPHONE"})  # an answer
    assert is_microphone({"sid": "TR_1"})  # source not known: an audio track
    assert not is_microphone({"sid": "TR_2", "type": "VIDEO", "source": "CAMERA"})
    assert not is_microphone({"sid": "TR_3", "source": "SCREEN_SHARE_AUDIO"})


def _person(identity, *, tracks, can_publish=True):
    """A participant as ListParticipants returns it (snake_case)."""
    return {
        "identity": identity,
        "joined_at": "1797870670",
        "permission": {"can_publish": can_publish, "can_publish_data": True},
        "tracks": tracks,
    }


def test_the_room_state_reads_livekits_answer(settings, monkeypatch):
    microphone = {"sid": "TR_1", "type": "AUDIO", "source": "MICROPHONE", "muted": False}
    answer = {
        "participants": [
            _person("speaking", tracks=[microphone]),
            _person("muted", tracks=[{**microphone, "sid": "TR_3", "muted": True}]),
            _person("camera-only", tracks=[{"sid": "TR_2", "type": "VIDEO", "source": "CAMERA"}]),
            _person("listener", tracks=[], can_publish=False),
        ]
    }
    livekit = LiveKit(settings)
    monkeypatch.setattr(livekit, "_call", lambda *_args: answer)

    members = {m.identity: m for m in livekit.members("room")}

    assert {name: m.muted for name, m in members.items()} == {
        "speaking": False,
        "muted": True,
        "camera-only": True,
        "listener": True,
    }
    assert [name for name, m in members.items() if m.listener] == ["listener"]
    assert members["speaking"].joined_at == datetime.fromtimestamp(1797870670, UTC)
