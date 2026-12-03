# OMIS Backend (FastAPI + PostgreSQL)

FastAPI REST API, SQLAlchemy 2.x models, and Alembic migrations for the **Organizational Meeting Intelligence System (OMIS)**.

Implemented work packages:
- **B-01**: Auth Foundation, Multi-Tenant Schema (all 19 SDS tables), RBAC & BR-07 Guard, Organization Settings, and Audit Log (EP-01 to EP-13).

## Prerequisites

- Python **3.11+**
- PostgreSQL **14+** (or Docker Desktop with `docker compose`)

## Environment Setup

Copy the repository `.env.example` to `.env` (at repo root or `backend/.env`) and set `JWT_SECRET` and `DATABASE_URL`:

```bash
cp .env.example .env
```

Key environment variables:
- `DATABASE_URL`: PostgreSQL connection URL (e.g. `postgresql+psycopg://omis:omis@localhost:5432/omis`)
- `TEST_DATABASE_URL`: PostgreSQL URL for `pytest` (e.g. `postgresql+psycopg://omis:omis@localhost:5432/omis_test`)
- `JWT_SECRET`: Strong secret key (>= 32 chars)
- `CORS_ORIGINS`: Comma-separated allowed frontend origins (default `http://localhost:5173`)
- `INVITATION_TOKEN_DAYS`: Invitation link lifetime in days (default `7`)

## Running with Docker Compose

From the repository root:

```bash
docker compose up --build
```

This starts:
- `db`: PostgreSQL 16 on port `5432`
- `api`: FastAPI on `http://localhost:8000` (API base path `/api/v1`, health check `/health` and `/api/v1/health`)

## Local Development Setup

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
```

Start the API locally (with PostgreSQL running):

```powershell
uvicorn app.main:app --reload --port 8000
```

Interactive OpenAPI docs are available at `http://localhost:8000/docs`.

## Database Migrations (Alembic)

Run migrations from `backend/`:

```powershell
# Apply all migrations
alembic upgrade head

# Check current revision
alembic current

# Roll back one revision
alembic downgrade -1
```

## Creating the platform Super Admin

The Super Admin owns the OMIS platform and belongs to no organization (docs/ISSUES.md #23). Create the account once per installation; the command asks for the password twice:

```powershell
# Local
python -m app.cli create-super-admin --email admin@example.org --name "OMIS Admin"

# Docker
docker compose exec api python -m app.cli create-super-admin --email admin@example.org
```

Organizations then ask to join on the "Request access" page; the Super Admin approves them, which creates each organization's first account (its CEO).

## Running Tests (`pytest`)

Tests run against a **real PostgreSQL** database (never SQLite). Each test runs inside a rolled-back transaction for isolation.

1. Ensure PostgreSQL is running and an `omis_test` database exists:
   ```sql
   CREATE DATABASE omis_test;
   ```
2. Set `TEST_DATABASE_URL` and run `pytest`:
   ```powershell
   $env:TEST_DATABASE_URL = "postgresql+psycopg://omis:omis@localhost:5432/omis_test"
   pytest tests/ -v --tb=short
   ```

## Linting (`ruff`)

```powershell
ruff check app/ migrations/ tests/
```

## Security & Architecture Notes

- **In-Process Rate Limiter (`NFR-SEC-10`)**: Login requests are limited to 10/min/IP using an in-memory sliding-window limiter behind the `RateLimiter` interface (`app/core/rate_limit.py`). Because state is held in-process, limits are **not shared across multiple API worker processes**; multi-worker deployments should swap in a Redis-backed implementation or reverse-proxy rate limiting.
- **Account Lockout (`FR-UM-04`)**: 5 consecutive failed logins lock the account for 15 minutes (`423 ACCOUNT_LOCKED`).
- **Session Inactivity (`NFR-SEC-14`)**: Access tokens carry a `sid` claim; `last_used_at` on the session is updated at most once per minute and sessions idle for > 30 minutes are rejected (`401 SESSION_EXPIRED`).
- **Audit Log (`FR-UM-16` / `DBR-07`)**: `audit_events` is append-only and `organization_id` is `NOT NULL`. Failed logins for an **unknown email**, and the platform Super Admin's own sign-in, sign-out and password events (docs/ISSUES.md #23), cannot be tied to a tenant, so they are written to the structured application log only rather than `audit_events`. Failed logins for existing accounts are audited under that account's organization.
- **BR-07 Guard**: `require_meeting_access()` in `app/core/authorization.py` explicitly blocks `SUPER_ADMIN` (`403 FORBIDDEN_MEETING_CONTENT`) from reading meeting content.
- **Suspended organizations (docs/ISSUES.md #23)**: `ensure_organization_active()` in `app/core/authorization.py` refuses their users at login, at token refresh and on every request (`403 ORGANIZATION_SUSPENDED`).
