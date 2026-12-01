# OMIS Project Status & File Tree

**Branch:** `feature/b01-auth-foundation` (rebased on `origin/main` at `bddcfd5`)  
**Date:** 2026-11-30

---

## 1. What Was Fetched from `main` (Done by Shoaib)

Rebasing onto `origin/main` brought in **PR #7 through PR #11** (`bddcfd5`), which completed the SRS/SDS v1.1, the full API contract, and the frontend application (running against mock handlers):

- **Design & Documentation (PR #10 — `b6f0cda`)**
  - `OMIS_SRS & SDS.pdf`: Completed SRS & SDS v1.1.
- **API Contract & Session Handling (PR #7 — `598bb57`, `241bdbb`)**
  - `backend/openapi.yaml`: Full REST API specification (EP-01+) serving as the shared frontend/backend contract.
  - Frontend API client (`frontend/src/api/*`), token/session handling with refresh and expiry, and `UPPER_SNAKE_CASE` enums (`UserRole`, `UserStatus`, `MeetingLanguage`, etc.).
- **Auth & Admin Screens (PR #8 — `f5816dd`)**
  - Login, Organization Registration, Forgot/Reset Password (`LoginPage`, `RegisterPage`, `ForgotPasswordPage`, `ResetPasswordPage`).
  - User Management, Password Link Dialog, Organization Settings, and Audit Log screens (`UsersPage`, `OrgSettingsPage`, `AuditLogPage`).
- **Meetings & Uploads (PR #9 — `0d5ecac`)**
  - Meeting list (table & calendar views), Schedule/Edit meeting form, Cancel meeting dialog, Processing status polling, Upload recording screen, and Device check / Join screen.
- **Meeting Records, Tasks, Dashboards & Search (PR #11 — `bddcfd5`)**
  - Meeting Record page with transcript & source passage highlights (`MeetingRecordPage`, `TranscriptPanel`), Speaker Mapping page (`SpeakerMappingPage`).
  - Task Review Queue (`ReviewQueuePage`) and My Tasks (`MyTasksPage`) with status transition validation.
  - Role-specific Dashboards with charts (`DashboardPage`, `RoleDashboards`) and Keyword Search (`SearchPage`).

---

## 2. What We Built (`feature/b01-auth-foundation` — Backend B-01)

Implemented Work Package **B-01 (Auth Foundation, Multi-Tenant Schema, RBAC, Org Settings & Audit Log)** in 6 incremental commits:

1. **`86d0dfd` — SDS/SRS Audit & Env Config**
   - Documented SDS/SRS vs. frontend contract discrepancies in `docs/ISSUES.md`.
   - Updated `.env.example` with `VITE_API_BASE_URL=http://localhost:8000/api/v1` and backend environment variables.
2. **`f0a09ff` — Project Skeleton, Models, Migration, Services & Routers**
   - **FastAPI App (`backend/app/main.py`)**: `/api/v1` base path (`CI-02`), CORS, security headers, structured JSON logging with token/password redaction (`NFR-SEC-11`), and consistent JSON error responses (`{"code", "message", "detail"}` + per-field `errors` for 422).
   - **Database Schema (`backend/app/models/`, `backend/migrations/versions/0001_initial_schema.py`)**: All **19 SDS tables** with UUID primary keys, UTC `TIMESTAMPTZ` (`DBR-04`), `organization_id` on every org-scoped table including child tables (`DBR-02`), and append-only `task_history` / `audit_events` (`DBR-07`).
   - **Auth & Security (`UC-01` to `UC-06`, `FR-UM-01` to `FR-UM-16`)**:
     - Argon2id password hashing (`NFR-SEC-02`) and password policy validation (`FR-UM-11`).
     - Short-lived JWT access tokens (30 min) with `sid` claim + SHA-256 hashed refresh tokens (7 days) with rotation and reuse detection (`NFR-SEC-03`).
     - Session inactivity timeout (> 30 min idle rejected, `last_used_at` updated at most once per minute, `NFR-SEC-14`).
     - Account lockout after 5 failed login attempts for 15 minutes (`FR-UM-04`) + in-process sliding-window login rate limiter (10 req/min/IP, `NFR-SEC-10`).
     - Invitation/reset tokens (`INVITATION_TOKEN_DAYS=7`) with SMTP stub fallback.
   - **Authorization & `BR-07`**: Reusable RBAC dependencies (`require_auth`, `require_role`, `require_super_admin`) and `require_meeting_access()` blocking `SUPER_ADMIN` from reading meeting content (`403 FORBIDDEN_MEETING_CONTENT`).
   - **Endpoints Implemented**: `/health`, `/api/v1/health`, and **EP-01 to EP-13** (`/auth/*`, `/users/*`, `/organization/settings`, `/audit-events`).
   - **Docker**: `docker-compose.yml` (`api` + PostgreSQL 16 `db`) and `backend/Dockerfile`.
3. **`da4b2df` — Invitation Email Org Name Fix**
   - Fixed `EP-07` (`create_user`) in `backend/app/routers/users.py` to load the organization's `name` instead of passing `organization_id`.
4. **`737438b` — Unit & API Test Suite**
   - Added unit tests (`test_security.py`, `test_rate_limiter.py`, `test_auth_service.py`, `test_user_service.py`) and HTTP API/RBAC tests (`test_auth_endpoints.py`, `test_users_endpoints.py`, `test_organization_endpoints.py`) targeting real PostgreSQL (`TEST_DATABASE_URL`).
5. **`ef2b6dc` — Backend Documentation**
   - Updated `backend/README.md` with Docker/local setup, Alembic migrations, PostgreSQL testing, `ruff` linting, and security/architecture notes.
6. **`cc1e539` — Lint & Schema Cleanups**
   - Applied `ruff` lint formatting and model/schema cleanups across `backend/app/` and `backend/migrations/`.

### Verification Status
- **Passed**: `ruff check app/ migrations/ tests/` (`All checks passed!`) and `pytest tests/unit/test_security.py tests/unit/test_rate_limiter.py` (**22 passed**).
- **Pending (requires Docker Desktop / PostgreSQL running)**: `docker compose up`, `alembic upgrade head`, and PostgreSQL-backed tests (`test_auth_service.py`, `test_user_service.py`, and `tests/api/*`).

---

## 3. Repository File Tree

```text
OMIS-FYP-/
├── .env.example
├── .gitattributes
├── .gitignore
├── CLAUDE.md
├── OMIS_SRS & SDS.pdf
├── README.md
├── docker-compose.yml
├── docs/
│   ├── ISSUES.md
│   ├── PROGRESS_AND_FILE_TREE.md
│   └── WORK_PACKAGES.md
├── backend/
│   ├── .gitkeep
│   ├── Dockerfile
│   ├── README.md
│   ├── alembic.ini
│   ├── openapi.yaml
│   ├── pyproject.toml
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py
│   │   ├── core/
│   │   │   ├── __init__.py
│   │   │   ├── authorization.py
│   │   │   ├── config.py
│   │   │   ├── database.py
│   │   │   ├── enums.py
│   │   │   ├── exceptions.py
│   │   │   ├── logging.py
│   │   │   ├── rate_limit.py
│   │   │   └── security.py
│   │   ├── models/
│   │   │   ├── __init__.py
│   │   │   ├── content.py
│   │   │   ├── meeting.py
│   │   │   ├── tenant.py
│   │   │   └── workflow.py
│   │   ├── repositories/
│   │   │   ├── __init__.py
│   │   │   ├── audit_event_repository.py
│   │   │   ├── auth_token_repository.py
│   │   │   ├── organization_repository.py
│   │   │   └── user_repository.py
│   │   ├── routers/
│   │   │   ├── __init__.py
│   │   │   ├── auth.py
│   │   │   ├── health.py
│   │   │   ├── organization.py
│   │   │   └── users.py
│   │   ├── schemas/
│   │   │   ├── __init__.py
│   │   │   ├── auth.py
│   │   │   ├── common.py
│   │   │   ├── organization.py
│   │   │   └── user.py
│   │   └── services/
│   │       ├── __init__.py
│   │       ├── auth_service.py
│   │       ├── email_service.py
│   │       ├── organization_service.py
│   │       └── user_service.py
│   ├── migrations/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/
│   │       └── 0001_initial_schema.py
│   └── tests/
│       ├── __init__.py
│       ├── conftest.py
│       ├── api/
│       │   ├── __init__.py
│       │   ├── test_auth_endpoints.py
│       │   ├── test_organization_endpoints.py
│       │   └── test_users_endpoints.py
│       └── unit/
│           ├── __init__.py
│           ├── test_auth_service.py
│           ├── test_rate_limiter.py
│           ├── test_security.py
│           └── test_user_service.py
└── frontend/
    ├── .gitignore
    ├── .prettierignore
    ├── .prettierrc.json
    ├── eslint.config.js
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── tsconfig.app.json
    ├── tsconfig.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    ├── public/
    │   └── favicon.svg
    └── src/
        ├── env.d.ts
        ├── main.tsx
        ├── setupTests.ts
        ├── api/          (admin, auth, client, config, dashboard, endpoints, errors, meetings, tasks, tokens, users + tests)
        ├── components/   (Avatar, AvatarStack, Badge, Button, Card, Charts, Checkbox, ConfirmDialog, Field, Input, Logo, MachineTag, Modal, Notice, PageHeader, ParticipantPicker, Tabs, Toast)
        ├── hooks/        (useAsync, useCurrentUser, useMediaCheck, useTheme)
        ├── layouts/      (AppLayout, Sidebar, TopBar, icons, navigation)
        ├── lib/          (dashboard, media, meetings, processing, recordingFile, search, tasks, transcript, validation + tests)
        ├── mocks/        (dashboards, data, handlers, records, users + tests)
        ├── pages/        (ErrorPage, ForgotPasswordPage, LoginPage, PlaceholderPage, RegisterPage, ResetPasswordPage, admin/, dashboard/, meetings/, record/, search/, tasks/)
        ├── routes/       (AppRoutes, CurrentUserProvider, RequireRole, RoleSwitcher, currentUserContext, landing, routeTable)
        ├── styles/       (global.css, tokens.css)
        ├── test/         (renderApp.tsx)
        └── types/        (admin, analysis, auth, common, dashboard, index, meetings, notifications, search, tasks, transcript)
```
