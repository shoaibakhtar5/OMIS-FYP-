# Live meetings with LiveKit (B-03)

How live meetings work in OMIS and how to run them locally. Built in the branches
`feature/b08-livekit-setup` (Docker), `feature/b09-live-meetings` (API) and
`feature/b10-live-transcription` (worker).

## What runs

| Service (docker-compose) | What it does |
| --- | --- |
| `livekit` | The media server (LiveKit 1.14.1, self-hosted). Browsers send and receive audio and video through it. It lets nobody in without a join token from our API. |
| `livekit-egress` | LiveKit's recorder (Egress 1.15.0). Records each participant's microphone to its own file. Video is never recorded (FR-MM-22). |
| `storage-init` | Runs once before the API on every start. Gives the recording files to group 1000, so Egress can write tracks and the worker can delete files (ISSUES #32). |

The browser connects to LiveKit directly. Our API only decides who may enter, opens
and closes the room, and keeps the record. The audio never passes through the API.

## Setup

1. In `.env` (see `.env.example`):
   - `LIVEKIT_API_KEY`: any name, for example `omis-dev`.
   - `LIVEKIT_API_SECRET`: a random secret of at least 32 characters:
     `python -c "import secrets; print(secrets.token_urlsafe(48))"`
   - `LIVEKIT_URL=ws://localhost:7880`: the address browsers connect to.
   - `LIVEKIT_NODE_IP=127.0.0.1`: the address LiveKit tells browsers to send audio to.
2. Start everything: `docker compose up -d`
3. Check: `curl http://localhost:7880` answers `OK`, and
   `docker compose logs livekit-egress` shows `service ready`.

Ports on this machine: 7880 (TCP, signalling), 7881 (TCP, media), 7882 (UDP, media).

## How a meeting goes

1. **Start** (EP-38): the organizer, at or after the scheduled time, after accepting
   the recording notice. The API creates the room (at most 10 people, closes 5 minutes
   after the last person leaves) and returns a join token valid for 10 minutes.
2. **Join** (EP-39): an invited participant gets a token while the meeting is in
   progress. A listener gets a token that cannot publish, so nothing of theirs is
   recorded. A rejoin gets a new token for the same person.
3. **In the room**: LiveKit sends signed webhooks to `/api/v1/rtc/events` (EP-42).
   The API saves join and leave times, and when someone's microphone track appears it
   asks Egress to record it to `<recording id>/<user id>-<track id>.ogg`, with the
   track's offset from the start.
4. **End** (EP-40): the organizer ends it, or the room closes by itself after
   5 minutes empty. Everyone is disconnected; the meeting is Ended and the recording
   Recorded. When Egress reports every file finished, the recording is queued.
5. **Worker**: each track is transcribed on its own, moved by its offset, tagged with
   its participant and merged in time order, with overlapping speech marked. No
   diarization and no speaker mapping. Then the analysis runs, as for uploads.

## Testing on other devices

- **This PC only**: works as configured above.
- **Other PCs on the same network**: set `LIVEKIT_NODE_IP` and `LIVEKIT_URL` to this
  PC's LAN address (`ipconfig`), and allow ports 7880, 7881 and 7882/UDP in the
  Windows firewall. Browsers allow the microphone only on `https://` pages or on
  `localhost`, so a plain `http://192.168...` page cannot use the microphone. For
  testing only, Chrome can treat that address as secure:
  `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.
- **Other networks**: need a server reachable from the internet, a domain with HTTPS
  (`wss://` for LiveKit), and TURN for strict networks. ngrok cannot carry the audio.
  Where to host is still to be decided (ISSUES #33).

## When something goes wrong

| What you see | Likely cause |
| --- | --- |
| Start answers 503 `RTC_UNAVAILABLE` | The `livekit` container is not running, or the keys in `.env` differ from what it started with (restart it after changing them). |
| The browser connects but nobody hears anyone | `LIVEKIT_NODE_IP` is not an address the browser can reach, or port 7882/UDP is blocked. |
| The meeting ended but stays Recorded | Egress did not report a finished file (ISSUES #33). Check `docker compose logs livekit-egress`. |
| Egress logs "permission denied" | `storage-init` did not run; `docker compose up storage-init`. |
