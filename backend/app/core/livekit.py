"""A small client for the self-hosted LiveKit server (B-03, CMP-06).

Three things go through it:
- join tokens: short-lived JWTs, signed with the LiveKit API secret, that let one
  user into one room (FR-MM-04, FR-MM-17). LiveKit refuses anyone without one.
- server calls: create and close a room, list who is in it, and record one audio
  track to a file (Egress). LiveKit's server API is HTTP with JSON ("Twirp"); each
  call carries its own short token with the right permission.
- webhooks: LiveKit tells us when people join or leave, when a microphone track
  appears and when a track file is finished. Each webhook is signed: the
  Authorization header is a JWT with the SHA-256 of the body (verify_webhook).

Uses PyJWT and the standard library only. Tests use FakeLiveKit, so no LiveKit
server is needed to run them.
"""

import base64
import hashlib
import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Depends

from app.core.config import Settings, get_settings

SERVER_CALL_SECONDS = 60  # lifetime of the token on one server call
TIMEOUT_SECONDS = 10


class LiveKitError(Exception):
    """LiveKit could not be reached or refused a call."""


class WebhookSignatureError(Exception):
    """A webhook that LiveKit did not sign (or whose body was changed)."""


def is_microphone(track: dict) -> bool:
    """A participant's microphone track, as LiveKit describes it in a webhook or a
    server answer.

    LiveKit's webhooks leave out fields that hold their default value: a microphone
    has "source": "MICROPHONE" but no "type", because AUDIO is the default type (and
    UNKNOWN the default source). Its server answers do include "type". Video and screen-share audio
    are not microphones and are never recorded (FR-MM-21, FR-MM-22).
    """
    return track.get("type", "AUDIO") == "AUDIO" and track.get("source", "UNKNOWN") in (
        "MICROPHONE",
        "UNKNOWN",
    )


@dataclass(frozen=True)
class RoomMember:
    """Someone in the room, as LiveKit sees them (EP-41)."""

    identity: str  # our user id
    muted: bool  # no microphone track, or it is muted
    listener: bool  # joined without permission to publish (UC-23 4.c)
    joined_at: datetime


class LiveKit:
    def __init__(self, settings: Settings) -> None:
        self._url = settings.livekit_api_url.rstrip("/")
        self._key = settings.livekit_api_key
        self._secret = settings.livekit_api_secret
        self._close_seconds = settings.live_room_close_seconds
        self._max_participants = settings.max_live_participants

    # ---- tokens ----------------------------------------------------------------------

    def _sign(self, identity: str, grant: dict, seconds: int, name: str | None = None) -> str:
        now = int(time.time())
        claims = {"iss": self._key, "sub": identity, "nbf": now, "exp": now + seconds}
        claims["video"] = grant
        if name:
            claims["name"] = name
        return jwt.encode(claims, self._secret, algorithm="HS256")

    def join_token(
        self, *, room: str, identity: str, name: str, listener: bool, minutes: int
    ) -> tuple[str, datetime]:
        """FR-MM-04: valid for this room only, for `minutes`. A listener may not
        publish, so no track of theirs is recorded (UC-23 4.c)."""
        grant = {
            "room": room,
            "roomJoin": True,
            "canSubscribe": True,
            "canPublish": not listener,
            "canPublishData": False,
            "canPublishSources": ["microphone", "camera"],
        }
        token = self._sign(identity, grant, minutes * 60, name=name)
        return token, datetime.now(UTC) + timedelta(minutes=minutes)

    # ---- server calls ------------------------------------------------------------------

    def _call(self, service: str, method: str, body: dict, grant: dict) -> dict:
        token = self._sign("omis-api", grant, SERVER_CALL_SECONDS)
        request = urllib.request.Request(
            f"{self._url}/twirp/livekit.{service}/{method}",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                return json.loads(response.read() or b"{}")
        except (urllib.error.URLError, OSError, ValueError) as exc:
            raise LiveKitError(f"LiveKit {method} failed: {exc}") from exc

    def create_room(self, room: str) -> None:
        """FR-MM-24: at most max_participants; FR-MM-18: closes after the last
        person has been gone for live_room_close_seconds."""
        self._call(
            "RoomService",
            "CreateRoom",
            {
                "name": room,
                "maxParticipants": self._max_participants,
                "emptyTimeout": self._close_seconds,
                "departureTimeout": self._close_seconds,
            },
            {"roomCreate": True},
        )

    def close_room(self, room: str) -> None:
        """Disconnects everyone; their recordings then stop (FR-MM-18)."""
        self._call("RoomService", "DeleteRoom", {"room": room}, {"roomCreate": True})

    def members(self, room: str) -> list[RoomMember]:
        """Who is in the room. LiveKit's server answers use snake_case field names
        (joined_at, can_publish); its webhooks use camelCase (handled elsewhere)."""
        answer = self._call(
            "RoomService", "ListParticipants", {"room": room}, {"room": room, "roomAdmin": True}
        )
        members = []
        for p in answer.get("participants", []):
            microphones = [t for t in p.get("tracks", []) if is_microphone(t)]
            members.append(
                RoomMember(
                    identity=p.get("identity", ""),
                    muted=not any(not t.get("muted", False) for t in microphones),
                    listener=not p.get("permission", {}).get("can_publish", False),
                    joined_at=datetime.fromtimestamp(int(p.get("joined_at", 0)), UTC),
                )
            )
        return members

    def record_track(self, room: str, track_id: str, filepath: str) -> None:
        """FR-MM-21: record one participant's audio track to its own file (Egress)."""
        self._call(
            "Egress",
            "StartTrackEgress",
            {"roomName": room, "trackId": track_id, "file": {"filepath": filepath}},
            {"room": room, "roomRecord": True},
        )

    # ---- webhooks ----------------------------------------------------------------------

    def verify_webhook(self, body: bytes, authorization: str | None) -> dict:
        """The event, if LiveKit signed it with our secret and the body is unchanged."""
        token = (authorization or "").removeprefix("Bearer ").strip()
        if not token:
            raise WebhookSignatureError("No signature")
        try:
            claims = jwt.decode(token, self._secret, algorithms=["HS256"], issuer=self._key)
        except jwt.PyJWTError as exc:
            raise WebhookSignatureError("Invalid signature") from exc
        digest = base64.b64encode(hashlib.sha256(body).digest()).decode()
        if claims.get("sha256") != digest:
            raise WebhookSignatureError("The body does not match the signature")
        try:
            return json.loads(body)
        except ValueError as exc:
            raise WebhookSignatureError("The body is not JSON") from exc


def get_livekit(settings: Settings = Depends(get_settings)) -> LiveKit:
    return LiveKit(settings)


class FakeLiveKit(LiveKit):
    """For tests: tokens and webhook checks are real; server calls are recorded."""

    def __init__(self, settings: Settings) -> None:
        super().__init__(settings)
        self.calls: list[tuple] = []
        self.room_members: list[RoomMember] = []
        self.down = False

    def _call(self, service: str, method: str, body: dict, grant: dict) -> dict:
        if self.down:
            raise LiveKitError("LiveKit is down")
        self.calls.append((method, body))
        return {}

    def members(self, room: str) -> list[RoomMember]:
        if self.down:
            raise LiveKitError("LiveKit is down")
        return self.room_members

    def sign_webhook(self, body: bytes) -> str:
        """What LiveKit sends in the Authorization header for this body."""
        digest = base64.b64encode(hashlib.sha256(body).digest()).decode()
        now = int(time.time())
        claims = {"iss": self._key, "nbf": now, "exp": now + 300, "sha256": digest}
        return jwt.encode(claims, self._secret, algorithm="HS256")
