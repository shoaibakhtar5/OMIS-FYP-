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
