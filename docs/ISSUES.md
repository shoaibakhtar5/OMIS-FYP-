# SDS / SRS Inconsistencies and Open Items

This file tracks discrepancies discovered between `Project Design Phase/OMIS_SRS_SDS.pdf`, the existing `frontend/` code, `.env.example`, and the system requirements during implementation of Work Package B-01 (`feature/b01-auth-foundation`). Per project policy, the PDF is not modified here; these items should be reconciled in the next SDS revision.

## 1. `organization_id` Missing on Org-Data Child Tables in SDS 3.5 (DBR-02)
- **Conflict**: Requirement `DBR-02` states: *"every table that holds organization data shall carry the identifier of the organization."* However, SDS Section 3.5 (Tables 46–49) only includes `organization_id` on `users`, `meetings`, and `audit_events`. Even `tasks` omits `organization_id` in Table 49, despite Figure 17 (ERD) and `frontend/src/types/task.ts` both including `organization_id` on `tasks`.
- **Implementation Decision**: `organization_id` (`UUID`, `NOT NULL`, FK to `organizations.id`) is included on every organization-scoped table (`users`, `auth_tokens`, `meetings`, `meeting_participants`, `meeting_history`, `recordings`, `recording_tracks`, `processing_jobs`, `transcript_segments`, `speaker_mappings`, `analysis_results`, `decisions`, `risks`, `source_refs`, `tasks`, `task_history`, `notifications`, `audit_events`), enforced by composite foreign keys and repository logic so a child row can never carry a different `organization_id` than its parent.
- **Action for SDS**: Update SDS Tables 46–49 to add `organization_id` to all org-scoped tables.

## 2. Audit Events for Failed Logins with Unknown E-mail (FR-UM-16 vs DBR-02)
- **Conflict**: `FR-UM-16` requires recording failed logins in the audit log, while `DBR-02` requires `organization_id` on `audit_events` (`NOT NULL` FK to `organizations.id`). When a failed login targets an unknown e-mail address, there is no associated user or organization.
- **Implementation Decision**: `audit_events.organization_id` remains `NOT NULL`. Failed logins for existing accounts are written to `audit_events` under that account's organization. Failed logins for unknown e-mail addresses are written to the structured application log only (never `audit_events`).
- **Action for SDS**: Clarify `FR-UM-16` / Table 49 to state that unknown-email login failures are recorded in application logs rather than tenant-scoped `audit_events`.

## 3. API Base URL Prefix (`/api/v1` vs `/api`) — Resolved
- **Conflict**: SDS `CI-02` and Appendix F require `/api/v1/...`, whereas older `.env.example` had `http://localhost:8000/api`.
- **Resolution**: Backend serves all versioned endpoints under `/api/v1` (with `/health` at root). `.env.example` and `frontend/src/api/config.ts` both use `http://localhost:8000/api/v1`.

## 4. JSON Field Casing (`camelCase` vs `snake_case`) — Resolved
- **Conflict**: SDS Table 25 specifies `snake_case` for Python and DB columns and defers JSON schema definitions to the generated OpenAPI document, whereas the frontend and `backend/openapi.yaml` use `camelCase`.
- **Resolution**: Python and PostgreSQL use `snake_case`; all JSON request/response payloads and `backend/openapi.yaml` use `camelCase` via Pydantic v2 aliases.
- **Action for SDS**: Note `camelCase` JSON convention in SDS Table 25 / Appendix F.

## 5. Error Response Body Shape (`CI-04` vs `frontend/src/api/client.ts`) — Resolved
- **Conflict**: `CI-04` and `backend/openapi.yaml` (`ApiError`) define `{code, message, details?}`, while `frontend/src/api/client.ts` reads `data.detail ?? data.message`.
- **Resolution**: Backend error responses return `{"code": "...", "message": "...", "detail": "...", "details": {...}}` (with `details.errors` for 422 validation errors and `details.lockedUntil` for `ACCOUNT_LOCKED`), satisfying both `openapi.yaml` and the frontend client.

## 6. Idle Session Timeout Tracking (`NFR-SEC-14` vs SDS Table 46 `auth_tokens`)
- **Conflict**: `NFR-SEC-14` requires ending a user's session after 30 minutes of inactivity, while SDS Table 46 `auth_tokens` only defines `used_at` and `revoked_at` (no `session_id` or `last_used_at`).
- **Implementation Decision**: Added `session_id` (`UUID`, nullable, indexed) and `last_used_at` (`TIMESTAMPTZ`, nullable) to `auth_tokens`. The JWT access token includes `sid` (`session_id`), `last_used_at` is throttled-updated at most once per minute on authenticated requests, and sessions with `last_used_at` older than 30 minutes are rejected and revoked.
- **Action for SDS**: Add `session_id` and `last_used_at` to `auth_tokens` in SDS Table 46.

## 7. Invitation Token Expiry (`FR-UM-10` vs SDS Table 46)
- **Conflict**: SDS Table 46 specifies 30 minutes for `password_reset` tokens and 7 days for `refresh` tokens, but omits an expiry duration for `invitation` tokens (`FR-UM-10`).
- **Implementation Decision**: `invitation` tokens default to 7 days, configurable via `INVITATION_TOKEN_DAYS`.
- **Action for SDS**: Document the 7-day invitation token lifetime in SDS Table 46 and `FR-UM-10`.

## 8. Python Version (SDS Table 6 vs B-01 Stack)
- **Note**: SDS Table 6 lists `Python 3.10 or later`, while B-01 uses `Python 3.11+` (compatible with 3.10+ rule).

## 9. `tasks` Table `organization_id` in Table 49 vs Figure 17
- Covered in Item 1 above: Figure 17 (ERD) shows `organization_id` on `Task`, while Table 49 text omitted it.

## 10. Ownership of the auth and admin backend (Work Division A-02 vs branch B-01) — Open
- **Conflict**: `docs/OMIS_Work_Division.pdf` assigns the backend of A-02 (FR-UM-01 to 16, UC-01 to 06, EP-01 to EP-13) to Member A (Shoaib Akhtar). It was built by Member B on `feature/b01-auth-foundation`. B-01 itself covers the backend skeleton, schema, migrations, containers, the proof of concept and the RTC trial.
- Related documents also disagree with the Work Division: `CLAUDE.md` says "A owns `frontend/`, B owns `backend/`", and SDS Table 45 (Section 3.4.3) still uses the older split and names.
- **Decision (Member B)**: Keep the built auth/admin backend. Member B will agree the hour rebalancing with Member A (Work Division Section 7). `CLAUDE.md` and `docs/WORK_PACKAGES.md` are not changed until that is agreed.
- **Action**: After agreement, update `CLAUDE.md`, `docs/WORK_PACKAGES.md` and SDS Section 3.4.3 / Table 45.
- **Update (2 December 2026)**: Member A's backend work plan (1 December 2026) hands the backend of A-02 and A-03 (EP-01 to EP-23) to Member B, and Member B accepts it. Still to agree: how the hours are rebalanced (Work Division Section 7), then the document updates above.

## 11. `transcript_segments.language` not in SDS Table 48 — Open
- **Conflict**: The column `transcript_segments.language` (nullable `varchar(10)`) exists in the model and migration, and `TranscriptSegment.language` is required (nullable) in `backend/openapi.yaml` and `frontend/src/types/transcript.ts` (used for right-to-left display, UI-06). SDS Table 48 does not list it.
- **Action for SDS**: Either add `language` to Table 48 or remove it from the schema and the contract. To be agreed by both members.

## 12. In-process login rate limiter vs NFR-SCL-01 — Resolved
- **Conflict**: NFR-SCL-01 requires that the API keeps no user state in its own memory. The login rate limiter (NFR-SEC-10, `app/core/rate_limit.py`) keeps its counters in process memory, so limits are not shared between API processes.
- **Planned fix**: Replace it with a Redis-backed implementation behind the existing `RateLimiter` interface once Redis is added for the job queue (TBC-06).
- **Resolution (20 December 2026)**: `RedisSlidingWindowRateLimiter` keeps the attempts in Redis, so every API process (and a restarted one) counts the same attempts. `LOGIN_RATE_LIMIT_BACKEND=redis` in Docker; `memory` stays the default for development and tests. Tests: `backend/tests/unit/test_redis_rate_limiter.py` (need `TEST_REDIS_URL`; skipped without it, as in CI today).
- **If Redis is down**: the attempt is allowed and a warning is logged, so people can still sign in; the account lockout after 5 failed attempts (FR-UM-04) still applies. Such a login can take a few seconds while the Redis host name does not resolve.

## 13. Branching model: `develop` (SDS Table 44) vs `main` (repository) — Open
- **Conflict**: SDS Table 44 describes `main`, `develop` and feature branches, with pull requests merged into `develop`. The repository has no `develop` branch, and `CLAUDE.md` / `README.md` send pull requests to `main`.
- **Action**: Agree which model applies and update SDS Table 44 or the repository rules to match.

## 14. `/health` endpoint not in SDS Appendix F — Open
- **Note**: The API serves `GET /health` and `GET /api/v1/health` (used for the container health check). These are not listed in Appendix F (EP-01 to EP-42).
- **Action for SDS**: Add the health endpoint to Appendix F, or agree to remove it.

## 15. Large binary files committed to the repository — Open (not removed)
- The following binaries are tracked in git (sizes from `git cat-file -s`). They are not removed, and pushed history is not rewritten.
  - `OMIS_SRS & SDS.pdf` (6,016,356 bytes)
  - `Project Design Phase/OMIS_SRS_SDS.pdf` (6,016,356 bytes; identical blob to the file above, so git stores it once)
  - `Project Design Phase/Sequence_diagrams.vpp` (1,183,744 bytes)
  - `Project Design Phase/Top-level use case diagram of OMIS.vpp` (983,040 bytes)
  - `Project Design Phase/OMIS-Component Diagram.vpp` (823,296 bytes)
  - `Project Design Phase/class_diagram.vpp` (823,296 bytes)
- **Action**: Both members to decide whether these stay in git, move to Git LFS, or are kept outside the repository.

## 16. Branch naming rule in `CLAUDE.md` — Open
- **Conflict**: `CLAUDE.md` and `README.md` say branches are `feature/<name>`. The agreed agent working rule is `feature/<work-package>-<short-name>` (for example `feature/b01-auth-foundation`). The current branch satisfies both.
- **Action**: Update `CLAUDE.md` / `README.md` if the work-package prefix becomes the team rule.

## 17. Dashboard widgets "load independently" (SDS 3.6.2 SC-03) vs one EP-35 payload — Resolved

- **Conflict**: Table 52 and FR-DB-07 say the dashboard widgets load independently, and a failing widget shows an error and a retry control without stopping the others. Appendix F has one endpoint, EP-35 `GET /dashboard`, that returns every widget in one payload, so one failed call blanked the whole page.
- **Proposal (Member A, `feature/dashboards-spec`)**: keep EP-35, and add an optional `widget` query parameter. `GET /dashboard?widget=openRisks` returns `{ kind, openRisks }` only; a widget of another role gives 400 `UNKNOWN_WIDGET`. The frontend asks once per widget, so each widget has its own loading, empty and error-with-Retry state. Without `widget` the endpoint still returns every widget of the role. Also `from`/`to` for the CEO decisions date filter, and `overdueTasks` (the list) replaces `overdueCount` for the PM and Employee ("overdue tasks" in Table 17).
- **Action for Member B**: agree the parameters in `openapi.yaml`, then build each widget as its own query, so one failing query only fails its widget.
- **Resolution**: EP-35 takes `widget`, `from` and `to` in the contract and on the server, and the dashboards use them.

## 18. Organization name in the header (UI-01) — Resolved

- **Conflict**: UI-01 puts the organization name in the header of every screen. Only the Super Admin can read the organization settings (EP-12), and `User` has only `orgId`.
- **Proposal (Member A, PR feature/screen-audit-fixes)**: `GET` and `PATCH /users/me` return a `Profile` schema, which is `User` plus `organizationName`. The frontend shows the name when it is present, and the mock sends it.
- **Action for Member B**: Add `organization_name` to the EP-11 response (`app/routers/users.py`).
- **Resolution**: `GET` and `PATCH /users/me` return `organizationName` (the `Profile` schema), always the caller's own organization; covered in `tests/api/test_cross_organization.py`.

## 19. Participant filter for search (SC-13) — Resolved

- **Conflict**: Table 52 lists a participant filter for search. EP-36 has `q`, `from`, `to` and `type`, but no participant parameter.
- **Action for Member B**: Add `participantId` to EP-36 in `openapi.yaml` when search is built (B-05). The frontend adds the filter once it is in the contract.
- **Resolution**: EP-36 takes `participantId`, and the search page has a Participant filter for the CEO and the managers. An Employee does not have it: the list of people (EP-10) is not open to that role.

## 20. Notification types: openapi.yaml vs `app/core/enums.py` — Resolved

- **Conflict**: `openapi.yaml` (and the frontend) name the notification types `MEETING_CHANGED`, `PROCESSING_FINISHED` and `REVIEW_WAITING`. The backend enum `NotificationType` uses `MEETING_UPDATED`, `RECORDING_PROCESSED` and `TASKS_PENDING_REVIEW` (the other three match).
- **Action for Member B**: Use the contract's names before EP-37 is built (cheap while migration 0001 is the only one).
- **Resolution**: `NotificationType` now uses the contract's names; migration `0002_notification_type_names` renames the PostgreSQL enum values in place. A unit test compares the enum with `openapi.yaml`.

## 21. Job queue technology (TBC-06) — Provisional: Celery with Redis

- **Open item**: SRS Appendix D TBC-06 leaves the choice between Celery with Redis and a simpler database-backed queue (also CMP-04).
- **Provisional decision (Member B)**: Celery with Redis, behind the `JobQueue` interface (`backend/app/core/job_queue.py`), so it can still be replaced. Reasons: Redis is also needed for the shared login rate limiter (item 12, NFR-SCL-01), and Celery gives late acknowledgement and redelivery without our own polling code. To be confirmed at milestone M1 with the proof-of-concept results.
- **Settings**: `acks_late`, `reject_on_worker_lost`, concurrency 1 and prefetch 1 (FR-SP-12, one job at a time in order); Redis visibility timeout 14 400 s (4 hours), above the 10 800 s recording limit; Redis with append-only persistence.
- **NFR-REL-04 limit and fix**: With Redis, a task whose whole worker was killed returns only after the visibility timeout (up to 4 hours). So, when the worker starts, it sets every `processing_jobs` row still `RUNNING` back to `QUEUED` and sends it again; a job starts only while `QUEUED`, so duplicate messages are skipped. **This is correct only with one worker.** With more than one worker, a starting worker would requeue jobs another worker is still running; that would need a heartbeat or lease column, which is not in SDS Table 47.
- **Job longer than the visibility timeout**: Redis hands the message out again, but with one worker it waits until the running job finishes and is then skipped (the job is no longer `QUEUED`).
- **Order after a restart (FR-SP-12)**: A job requeued on restart is sent again, so it goes to the back of the queue, behind jobs queued while the worker was down. Strict queue order is therefore not kept across a worker restart.
- **Platform**: Celery does not support native Windows; the worker runs in Docker or WSL (`worker/README.md`).
- **Action for SDS**: Record the TBC-06 decision in Appendix D once confirmed, and note the single-worker limit under CMP-04.

## 22. Notifications foreign key `ON DELETE SET NULL` on `(meeting_id, organization_id)` — Worked around
- **Problem**: Migration 0001 declares `fk_notifications_meeting_org` as `ON DELETE SET NULL` on the column pair. Deleting a meeting would set both columns to null, but `notifications.organization_id` is `NOT NULL`, so the delete would fail as soon as a notification points to the meeting.
- **Current handling**: `MeetingRepository.delete` first clears only `notifications.meeting_id` for that meeting, then deletes the meeting (EP-16, UC-12). Covered by `tests/api/test_meetings_endpoints.py`.
- **Action**: In a later migration, change the constraint to `ON DELETE SET NULL (meeting_id)` (PostgreSQL 15 or later) so the database handles it without the extra step.

## 23. Platform model: the Super Admin owns OMIS, organizations join by request — Agreed, backend built

- **Conflict**: SRS v1.1 treats the Super Admin as the administrator of one organization: EP-01 / UC-01 (FR-UM-01) registers an organization and makes its first user the Super Admin, who then manages users (EP-07 to EP-09), the settings (EP-12) and the audit log (EP-13), and has a system-status dashboard (Table 17). The product owner decided instead that the Super Admin is the owner of the OMIS platform: organizations ask to join, the Super Admin approves them, and each organization manages its own accounts.
- **Decision (product owner, 2 December 2026)**:
  - An organization sends an access request (EP-01, `POST /organization-requests`, screen SC-02 "Request access"). Nothing is created and nobody is signed in.
  - The Super Admin lists requests and organizations (EP-43), approves (EP-44) or rejects (EP-45) a request, suspends or reactivates an organization (EP-46), issues a new password link for its first account (EP-47) and reads the platform audit log (EP-48). Approving activates the organization and creates its first account: the contact person as CEO, INVITED, with a one-time password link.
  - The Super Admin belongs to no organization (`User.orgId` is null), has no dashboard and never reads meeting content (BR-07 unchanged).
  - Inside an organization, the CEO and the HR Manager manage users (EP-07 to EP-09). Only the CEO creates or changes CEO accounts (403 `CEO_ONLY`). Nobody changes their own role or status (400 `OWN_ACCOUNT`), so an organization always keeps an active CEO; `LAST_SUPER_ADMIN` goes away. Only the CEO changes the organization settings (EP-12) and reads its audit log (EP-13).
  - A suspended organization's users cannot sign in or call the API (403 `ORGANIZATION_SUSPENDED`).
  - Upload recording (UC-10, SC-06) is for meetings held outside OMIS: the uploader enters the title, when it took place (not in the future), the language and, optionally, who took part and the agenda. EP-17 becomes `POST /uploads`; EP-19 creates the meeting record, already ENDED, when the upload is complete. Meetings scheduled in OMIS are recorded in the live room, not uploaded. The menu has its own "Upload recording" item for the CEO and the managers.
- **Contract**: proposed in `backend/openapi.yaml` (see the "Platform model" note in `info.description`). The replaced SRS operations (`POST /auth/register-organization`, `POST /meetings/{id}/recordings`, `SuperAdminDashboard`) are kept, marked `deprecated`, until the backend has moved, so the contract test still finds every implemented path. Update (Member B): `POST /meetings/{id}/recordings` is removed; the backend implements `POST /uploads`. EP-17 writes nothing to the database: it reserves the `meetingId` and `recordingId` and keeps the meeting details in a `session.json` file in the upload folder (named after the recording id). EP-19 checks the file and only then creates the meeting (ENDED; `scheduledStart`, `startedAt` and `endedAt` all equal `heldAt`; `expectedMinutes` from the file's length), its participants and the recording (Queued). An invalid file deletes the folder. An upload that is started and never completed creates no meeting; it only leaves its folder, which the clean-up job of plan Step 7 removes.
- **Frontend**: built against the mock on `feature/platform-owner-and-uploads` (request page, Organizations and platform Audit log screens, new menus and route guards, standalone upload page).
- **Action for Member B**: agree the contract, then build it (organization status and request columns, the platform endpoints, the role changes on EP-07 to EP-13 and EP-35, the suspension check on login, refresh and every request, `POST /uploads`, a seed or command for the platform Super Admin).
- **Action for SDS/SRS**: update UC-01, FR-UM-01, Table 15 (roles), Table 17 (no Super Admin dashboard), SC-02, SC-06, SC-11 and SC-12, UC-10 and Appendix F (EP-01, EP-17, EP-43 to EP-48).
- **Backend (Member B, 2 December 2026)**: contract agreed and built on `feature/b-platform-model`; `POST /auth/register-organization` and `SuperAdminDashboard` are removed from the contract.
  - Migration `0003_platform_model`: the organization request columns; existing organizations become ACTIVE with their earliest user as contact, and their Super Admin accounts become CEO accounts. `users.organization_id` is null for the Super Admin only (database check). `auth_tokens.organization_id` may be null for the Super Admin's own tokens. `audit_events.organization_id` stays NOT NULL (item 2, Member A's plan of 2 December): platform events use the organization they concern, and the Super Admin's own sign-in, sign-out and password events go to the application log.
  - The audit actor key is now `actor_id -> users.id` instead of the pair (actor, organization): the Super Admin acts on organizations they do not belong to, and platform events belong to the organization they concern.
  - Agreed with Member A's plan of 2 December: EP-01 is rate-limited like login (429); suspending revokes the organization's refresh tokens (EP-46), and a refresh during suspension answers 403 `ORGANIZATION_SUSPENDED`; the role SUPER_ADMIN on EP-07/EP-08 answers 400 `INVALID_ROLE`; lists default to 20 per page (openapi `PageSize`).
  - The platform Super Admin is created once with `python -m app.cli create-super-admin --email ...` (backend/README.md).
  - `ProfileResponse.organizationName` is nullable in the contract, null for the Super Admin, as the frontend mock already returns.
  - EP-35 (dashboard) is not built yet; it will refuse the Super Admin when it is (plan Step 5).

## 24. Rate limiter trusts the `X-Forwarded-For` header — Resolved

- **Found by**: Member A, review of PR #29 (3 December 2026).
- **Problem**: `client_ip()` in `backend/app/core/rate_limit.py` takes the first address of `X-Forwarded-For` when the header is present. A client can send any value there, so it can get around the login and EP-01 limits by changing it on every request.
- **Fix (with the deployment, Step 9)**: trust `X-Forwarded-For` only when the request comes from our own reverse proxy (a configured list of proxy addresses), and otherwise use the socket address. Add a test that a forged header from an untrusted address does not change the key.
- Not blocking: the limiter is still in-memory and single-process until the Redis limiter of Step 9.
- **Resolution (Step 9)**: `extract_client_ip()` reads only the address of the connection. uvicorn replaces it with the forwarded address only for requests from a proxy listed in `FORWARDED_ALLOW_IPS` (`.env.example`; by default nothing outside the container). Test: `test_rate_limit_login_ignores_a_forwarded_address_sent_by_the_client`.

## 25. Recording notice text for every participant (BR-05) — Resolved

- **Conflict**: the recording notice that participants read before joining a meeting is the organization's text (`OrgSettings.consentText`, UC-06), but only the CEO may read the settings (EP-12). Employees and managers who join a meeting could not get the text, so the screens showed a fixed sentence.
- **Proposal**: `GET /users/me` (EP-11, schema `Profile`) also returns `consentText`, the organization's recording notice, the same way it already returns `organizationName`. Null for the platform Super Admin. The frontend shows a standard sentence when the text is empty.
- **Contract**: proposed in `backend/openapi.yaml` (`Profile.consentText`, optional and nullable).
- **Frontend**: the device check (SC-15), the live room notice (SC-16) and the upload consent (SC-06) show the text from the profile (`feature/frontend-security`).
- **Backend**: `ProfileResponse.consentText` comes from `organizations.consent_text`; null for the Super Admin (`feature/b-profile-consent`).

## 26. Correcting the speaker mapping of a Ready meeting (UC-11 1.a, FR-MA-09) — Resolved

- **Conflict**: UC-11 alternative 1.a lets the organizer open the mapping screen for a meeting that is already Ready, to correct a mapping, and then offers to run the analysis again (FR-MA-09). The B-03 server (`PUT /meetings/{id}/speaker-mapping`, PR #34) accepts a mapping only while the recording is Awaiting Speaker Mapping and answers `400 INVALID_STATE` otherwise; `openapi.yaml` says the same.
- **Frontend for now** (`feature/integrate-transcript-speakers`): follows the server. "Map speakers" shows only while the mapping is due; on a Ready meeting the mapping screen says the speakers are already matched and a correction is not available yet.
- **Proposal for Member B**: allow EP-25 on a Ready upload. It updates `speaker_mappings` (the segments stay unchanged, BR-13) and leaves the status Ready; the organizer then runs the analysis again with `POST /meetings/{id}/analysis/rerun` (EP-26), which replaces only unreviewed suggested tasks. When this is built, the frontend shows the link again on Ready meetings (one condition in `MeetingRecordPage.tsx` and `SpeakerMappingPage.tsx`).
- **Decision**: as in the partner backend plan (EP-25: "only while AWAITING_SPEAKER_MAPPING or READY"; "after saving, the status goes to ANALYZING"). Saving a mapping on a Ready upload updates `speaker_mappings` (segments unchanged, BR-13) and starts the analysis again in the same call; no separate re-run is needed. Other states still answer `400 INVALID_STATE` (`fix/b-speaker-mapping-ready`).
- **Frontend**: "Map speakers" shows again on a Ready uploaded meeting for its organizer, and the mapping screen opens there to correct it (`feature/integrate-tasks`).

## 27. Mixed English/Urdu recordings get one language per file — Known limitation

- **What happens**: for a meeting whose language is "mixed", Whisper detects the language once and transcribes the whole file in it, choosing only between English and Urdu (Hindi counts as Urdu, since Whisper often hears spoken Urdu as Hindi). In a mostly Urdu meeting the English sentences come out in Urdu script, and the other way round. Meetings set to English or Urdu are not affected.
- **Live meetings** (Step 6) will use the same rule for each participant's track.
- **Why**: detecting the language per segment means a second Whisper pass for each segment, which is several times slower on the CPU-only server we have.
- **Later**: per-segment language detection, if time allows; the word error rate of mixed samples is measured in Step 8 (B-06) and reported.

## 28. Temporary model host: Ollama and the speech models on Colab via ngrok — Decided (until a GPU server)

- **Need**: the analysis (B-04) needs a language model (TBC-02). It must finish a 60-minute transcript within 5 minutes (NFR-PERF-07), which a laptop CPU cannot do with an 8B model, and neither team member has a suitable GPU.
- **Speech measured on our laptop** (Intel Core i5-6300U, 2 cores, Docker with 4 threads), a 10-minute English upload: transcription (faster-whisper small, int8) 600 s, diarization (pyannote 3.1) 2,952 s, about 59 minutes in total. A 60-minute meeting would take about 6 hours, so uploads are not usable on this hardware.
- **For now**: one free GPU notebook (Kaggle with two T4s, or Google Colab with one) runs all the models, reached through an ngrok tunnel on a fixed domain with a password (`tools/colab/omis_ai_server.ipynb`):
  - the language model: Qwen3 8B on Ollama;
  - with `SPEECH_PROVIDER=remote`, also the speech models: faster-whisper large-v3-turbo and pyannote 3.1. The default, `local`, keeps them on the worker's CPU.
  - The tokens and the password stay in the notebook's Secrets and `.env`, never in git. The `HF_TOKEN` account must accept the terms of pyannote/speaker-diarization-3.1, pyannote/segmentation-3.0 and pyannote/speaker-diarization-community-1.
- **Data**: while the notebook runs, transcripts with participant names and roles (FR-MA-13 limits what is sent) and, with remote speech, the meeting audio itself are processed in the Colab runtime. Nothing is stored there after the runtime is deleted. The SRS allows a model outside the organization if the organization is informed and it can be switched to a local model (NFR-SEC-12); the recording notice (BR-05) should say so while this host is used. Pointing `LLM_BASE_URL` at a local Ollama and setting `SPEECH_PROVIDER=local` switches back, with no code change.
- **Limits**:
  - Free Kaggle and Colab give limited GPU time (Kaggle: a weekly quota, sessions up to 12 hours), disconnect when idle, and are not meant for hosting services, so this is for testing and the demo only.
  - The ngrok free plan has a monthly data allowance; each upload sends its 16 kHz WAV (about 2 MB per minute of audio).
  - When the runtime is down, jobs fail with "The analysis service is not available right now. Try again later." (after 3 retries, FR-MA-12) or "The speech service is not available right now. Try again later.", and the organizer retries them (EP-21).
- **Replacing it**: the worker only knows `LanguageModel` (`worker/adapters/llm.py`) and `Transcriber`/`Diarizer` (`worker/adapters/speech.py`). A GPU server running the same notebook code, or Ollama plus local speech on a stronger machine, needs only `.env` changes. Then delete `tools/colab/`.
- **Not tested yet**: a long Urdu transcript. Each part sent to the model is at most 24,000 characters (`LLM_PART_CHARS`) with a 16,384-token context, chosen from English tests. Urdu text uses more tokens per character, and Ollama can cut an over-long prompt without an error. To check with one long Urdu meeting when the GPU notebook runs, and lower `LLM_PART_CHARS` if the prompt is cut.
- **Decision** (December 2026): the supervisor (Engr. Amir Sohail) agreed that meeting data may be processed on this host, and that the recording notice (BR-05) tells participants so (NFR-SEC-12). The notice is each organization's own text (`consentText`, item 25), so the organization's notice, and the frontend's standard sentence used when it is empty, must mention it.
- **Still to decide**: the final host for deployment (Step 9).

## 29. A re-run deletes the history of the suggestions it replaces (DBR-07, FR-MA-09) — Explained

- **Conflict**: `task_history` is append-only (DBR-07), but running the analysis again (FR-MA-09) deletes the suggested tasks nobody reviewed, and with them their history rows (only the "created" entry), because the history has a foreign key to the task.
- **Why it is acceptable**: FR-MA-09 says a new run "shall replace ... unreviewed suggested tasks". Those tasks were never seen as decisions of anyone: they are model output that the new run supersedes, like the earlier summary. Everything a person did stays: approved, rejected and edited tasks (an `EDITED` entry counts as reviewed) are kept with their full history.
- **Later**: if an audit of replaced suggestions is needed, mark them `REPLACED` instead of deleting them (a new task status, SDS change).

## 30. The summary is always written in English — Decided

- **What happens**: the prompt (`analysis-v1`, now `analysis-v2`) asks for the summary, decisions, risks and tasks in English, for English, Urdu and mixed meetings, and `analysis_results.language` is saved as `en`.
- **SRS**: content "may be in English or Urdu, or a mixture" (SRS 6.2, Internationalization and Localization); no requirement says in which language the analysis is written.
- **Why English for now**: the interface is in English (SRS 6.2), the model's Urdu output is less reliable, and one language makes the task titles searchable together.
- **Decision** (Member B, December 2026): the summary, decisions, risks and tasks stay in English for every meeting language. The transcript itself stays in the language spoken. Writing the analysis in the meeting's language would need a new prompt version.

## 31. A re-run can suggest a task that was already approved or rejected — Known limitation

- **What happens**: a re-run (FR-MA-09) keeps the approved, rejected and edited tasks and adds new suggestions for the action items it finds, so an item already decided on can be suggested again.
- **SRS**: FR-MA-09 only says the earlier decisions are not changed; it does not ask to compare old and new items.
- **For now**: the reviewer rejects the repeated suggestion. A later improvement: skip a new item that cites the same transcript passages as a task that is kept.

## 32. Recording files are shared by three containers — Explained

- **What happens**: the API (user 1000) saves uploads, the LiveKit recorder (Egress, user 1001) writes the live tracks, and the worker (user 1000) reads them and deletes them when the retention period ends (BR-16). Without a shared owner, Egress could not write its tracks and the worker could not delete any file.
- **Resolution**: the recording files belong to user and group 1000. `storage-init` in `docker-compose.yml` sets this on every start (also for files saved when the API still ran as root), Egress joins the group (`group_add`), and the backend creates group-writable folders (`app/core/storage.py`).
- **Trade-off**: Egress and the worker can write to and delete any recording, not only their own. That the original recordings are never changed (only deleted by the organizer or the retention rule) is enforced by our code, not by the operating system.
- **Done (Step 9, security)**: the API runs as the non-root user 1000, the same user as the worker (`backend/Dockerfile`).

## 33. Live meetings (B-03): points to know — Explained

- **EP-42 receives LiveKit's own webhook**: the RTC server decides the format and the signature, so the API reads LiveKit's events and maps them to the `RtcEvent` kinds of the contract (participant joined or left, track recorded). Only the server calls this endpoint; the browser never does, so the frontend is not affected.
- **Start time**: the API lets the organizer start at or after the scheduled time (FR-MM-16). The frontend mock allows 10 minutes early; the frontend should follow the API (TOO_EARLY) or the SRS should be changed.
- **Speaking**: `RoomParticipant.speaking` is always false from the API. The active speaker changes many times a second; the browser gets it from LiveKit directly (FR-MM-19).
- **Known limitation**: processing starts when the meeting has ended and LiveKit has reported every track file as finished. If one of those reports never arrives (for example the API was down at that moment), the recording stays Recorded. Later: a periodic check that queues such recordings after a few minutes.
- **Other networks**: the setup works on this PC and on the LAN. Other networks need a public server, a domain with HTTPS and TURN (to be decided).
- **LiveKit's two JSON formats** (checked against LiveKit 1.14, 21 December 2026): webhooks use camelCase and leave out default values, so a microphone track has `"source": "MICROPHONE"` but no `"type"` (AUDIO is the default); server answers such as ListParticipants use snake_case (`joined_at`, `can_publish`) and include `type`. Reading `type` without a default made every live meeting end as Failed, and reading camelCase in the room state showed everyone as a listener; both fixed (`is_microphone()` and `LiveKit.members()` in `backend/app/core/livekit.py`). Found by Member A.

## 34. Known security advisories in the worker's speech packages (pip-audit) — Accepted for now

- **Check (Step 9, 20 December 2026)**: `pip-audit` on the packages installed in the API and worker images. API: no known advisories. Worker: `filelock` 4.2.4, `setuptools` 78.1.0 and `torch` 2.5.1.
- **Fixed**: `filelock` 4.3.0 and `setuptools` 84.1.0 are now the minimum versions in the `speech` extras (`worker/pyproject.toml`).
- **Accepted**: `torch` stays at 2.5.1, because the pyannote 3.x model files do not load with torch 2.6 or later. Its advisories need a crafted model file (or a crafted model run through the compiler); the worker loads only the fixed Whisper and pyannote models from Hugging Face, never a file from a user (uploads are audio, converted by FFmpeg).
- **Also accepted**: `pytest` 8.4.2 in the development tools (shared `/tmp` folder on a multi-user Unix machine; fixed in pytest 9, a major version). It is used only for the tests and is not in the images.
- **Later**: update torch when the worker moves to pyannote 4. Run `pip-audit` again before the final release.

## 35. HR participation and very small departments (BR-08) — Decided

- **Found by**: Member A, remaining-work review (20 December 2026).
- **Problem**: BR-08 says participation shown to the HR Manager never identifies an individual. The figures of a department with one or two members point to those people.
- **Decision (Member B, 20 December 2026)**: departments with fewer than 3 members (`MIN_DEPARTMENT_SIZE` in `backend/app/services/dashboard_service.py`) are shown together as one row, "Other departments". If those departments have fewer than 3 members in all, that row is left out too. "No department" follows the same rule.
- **Frontend**: the row is an ordinary `DepartmentParticipation` entry whose `department` is "Other departments"; no change to the API shape.
