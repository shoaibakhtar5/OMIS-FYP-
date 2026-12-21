# Connecting the frontend to the real backend

The frontend runs on a built-in mock backend until it is told otherwise. This guide starts the real backend with Docker and switches the frontend over one endpoint group at a time. Each group has a checklist.

## 1. Start the backend with Docker

From the repository root:

1. Copy `.env.example` to `.env` if you have not already. Never commit `.env`.
2. If a local PostgreSQL already uses port 5432, set `DB_HOST_PORT=5433` in `.env`. Use the same port in `DATABASE_URL` and `TEST_DATABASE_URL`.
3. Start everything:

   ```bash
   docker compose up --build
   ```

   This starts `db` (PostgreSQL), `redis` (job queue), `worker` (recording processing) and `api` (FastAPI on port 8000). The `api` container applies the database migrations (`alembic upgrade head`) before it starts.
4. Check that it answers:
   - Health: <http://localhost:8000/api/v1/health>
   - API docs: <http://localhost:8000/api/v1/docs>
5. Create the platform Super Admin once. The command asks for the password:

   ```bash
   docker compose exec api python -m app.cli create-super-admin --email admin@example.org
   ```

6. Speech-to-text in the worker needs `HF_TOKEN` in `.env` (see the comment there). Without it, uploads are accepted but processing stops at the transcription step.

The backend allows `http://localhost:5173` in `CORS_ORIGINS` by default, so the dev server can call it.

## 2. Point the frontend at it

All settings are in the root `.env`, which the frontend reads too (`envDir: '..'` in `vite.config.ts`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:8000/api/v1` | Where real requests go |
| `VITE_MOCK_AUTH` | `true` | Sign-in, users, organization settings, audit log, platform (EP-01 to EP-13, EP-43 to EP-48) |
| `VITE_MOCK_MEETINGS` | `true` | Schedule and manage meetings, live room (EP-14 to EP-16, EP-38 to EP-42) |
| `VITE_MOCK_RECORDINGS` | `true` | Upload, status, playback, transcript, speakers, analysis (EP-17 to EP-26) |
| `VITE_MOCK_TASKS` | `true` | Task review and tracking (EP-27 to EP-34) |
| `VITE_MOCK_DASHBOARD` | `true` | Dashboard, search, notifications (EP-35 to EP-37) |

`true`, or no value, keeps the group on the mock. `false` sends the group to the server. Restart `npm run dev` after changing `.env`.

Two rules decide what really goes to the server (`isMocked` in `frontend/src/api/config.ts`):

- **Auth first.** While `VITE_MOCK_AUTH=true`, every group stays on the mock, whatever its own flag says, because the server does not accept the mock's sign-in tokens.
- **Only built endpoints.** A group set to `false` sends only the endpoints listed in `REAL_ENDPOINTS`. The rest of that group stays on the mock until the backend builds them. Today every endpoint of the contract is served, so nothing of a real group stays on the mock.

## 3. Switch the groups in this order

Do one group at a time and work through its checklist before moving on.

1. `VITE_MOCK_AUTH=false`
2. `VITE_MOCK_MEETINGS=false`
3. `VITE_MOCK_RECORDINGS=false`
4. `VITE_MOCK_TASKS=false`
5. `VITE_MOCK_DASHBOARD=false` (nothing in this group is built yet, so this changes nothing today)

To go back, set the flag to `true` again.

## 4. Checklist per group

Accounts on the real server: the `@omis.test` demo accounts exist only in the mock, and the server refuses reserved domains such as `.test` and `.local`. Use addresses such as `name@example.com`.

### Auth (EP-01 to EP-13, EP-43 to EP-48)

- [ ] The login page no longer shows the "Mock mode" hint, and the role switcher is gone from the top bar.
- [ ] Request access for a new organization on the "Request access" page (EP-01).
- [ ] Log in as the Super Admin and approve the request (EP-43, EP-44). Copy the first-account link (EP-47).
- [ ] Open the link, set the CEO password and log in (EP-06, EP-02).
- [ ] As the CEO, invite a project manager and an employee, and open their password links (EP-07, EP-09).
- [ ] Change a user's role, then deactivate and reactivate them (EP-08).
- [ ] Edit your profile and change your password (EP-11).
- [ ] Change the organization settings, and see the change in the audit log (EP-12, EP-13).
- [ ] Wrong password: "Incorrect e-mail or password". After repeated wrong tries the account is locked for a while, and the message says for how long.
- [ ] Suspend the organization as the Super Admin: its users are signed out with the suspended message (EP-46).
- [ ] Leave the app idle for 30 minutes: the session ends.

### Meetings (EP-14 to EP-16)

- [ ] Schedule a meeting with participants (EP-14). It shows in the list and the calendar.
- [ ] Open it, edit the title, and cancel it (EP-15, EP-16).
- [ ] A participant sees the meeting; someone who was not invited gets "No access".
- [ ] Delete a meeting as its organizer (EP-16).
- [ ] Live meeting (EP-38 to EP-41, needs the `livekit` container; see docs/live-meetings.md): the organizer can start only at the scheduled time (TOO_EARLY before it). An invited person joins from a second browser. Both see each other in the room and hear each other, the speaking ring follows the voice, and Mute works. With both cameras on, each sees the other; turning one off brings the avatar back.
- [ ] Join as a listener: no microphone or camera is sent, and you show as "listener".
- [ ] The host ends the meeting: the other browser shows that the meeting ended, and the recording moves to processing.

### Recordings (EP-17 to EP-25)

- [ ] Upload a short mp3 or wav recording with the consent box ticked (EP-17 to EP-19). The progress bar moves part by part.
- [ ] Unticked consent: the server refuses it, and the message shows under the checkbox.
- [ ] Stop the API container during an upload, start it again, and press Retry: the upload carries on from the last part that was sent.
- [ ] The processing status moves through Queued, Transcribing and Separating voices (EP-20). The wait between polls grows while nothing changes, up to 30 seconds.
- [ ] Map the speakers when asked (EP-25), then read the transcript (EP-24).
- [ ] Play the recording (EP-23) and delete its file (EP-22).
- [ ] A failed recording can be retried by its organizer (EP-21).
- [ ] The summary, decisions and risks show on the meeting once processing is Ready (EP-26).

### Tasks (EP-27 to EP-34)

- [ ] The meeting's Tasks tab lists its tasks (EP-27); the organizer adds a manual task (EP-32).
- [ ] The review queue lists suggested tasks (EP-28). Edit, approve, approve several at once, reject with a reason, and reassign (EP-29 to EP-31).
- [ ] As the owner, My tasks shows the task; move it to In progress and Completed (EP-33).
- [ ] The task history shows each change (EP-34).

### Dashboard (EP-35 to EP-37)

- [ ] Each role's dashboard widgets load one by one (EP-35). Change the period to 7, 30 or 90 days.
- [ ] Search finds a meeting by a word of its title or summary, and approved tasks, decisions, risks and transcript passages (EP-36). Several words must all match, in any order. One character shows "Enter at least two characters." The Participant filter keeps only the meetings that person organized or was invited to; an Employee does not see this filter.
- [ ] Schedule a meeting that invites another user. Signed in as them, the bell shows one unread notification; opening it marks it read, and "Mark all as read" clears the count (EP-37).

## 5. When something goes wrong

All errors pass through `userMessage` in `frontend/src/api/errors.ts`:

| What happened | What the user sees |
| --- | --- |
| Server not reached (down, wrong URL, CORS) | "Could not reach the OMIS server. Check your connection and try again." |
| 401 | The session ended; the app tries one token refresh first, then signs out |
| 403 | The server's reason, or "You are not allowed to do this." A page that fails to load shows "No access" |
| 404 | The server's reason, or "This was not found. It may have been deleted." |
| 409 | The server's reason (wrong state), or "This was changed in the meantime." |
| 422 | The fields to check, or the server's reason |
| 5xx | "The OMIS server had a problem. Try again in a minute." (the server's text is never shown) |

To see what was sent, open the browser's Network tab and look for requests to `localhost:8000`.

## 6. When the backend builds a new endpoint

1. Add its number to `REAL_ENDPOINTS` in `frontend/src/api/config.ts`.
2. Run `npm run test` in `frontend/`. `src/api/openapiContract.test.ts` checks the mock's answer for every endpoint against `backend/openapi.yaml`. If the YAML changed, the mock or the TypeScript types may need the same change.
3. Work through the group's checklist above against the real server.
