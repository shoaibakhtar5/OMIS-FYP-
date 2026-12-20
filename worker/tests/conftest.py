"""Fixtures for worker tests.

The job tests need PostgreSQL (TEST_DATABASE_URL, a database whose name ends with
'_test'). Each test creates a temporary processing_jobs table inside a transaction
that is rolled back, so no real table or data is touched.
"""

import os

import pytest
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.exc import ArgumentError


def _test_database_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        raise pytest.UsageError(
            "TEST_DATABASE_URL is not set. Set it to a PostgreSQL test database whose "
            "name ends with '_test', e.g. postgresql+psycopg://omis:<password>@localhost:5433/omis_test"
        )
    try:
        database = make_url(url).database
    except ArgumentError as exc:
        raise pytest.UsageError("TEST_DATABASE_URL is not a valid database URL.") from exc
    if not database or not database.endswith("_test"):
        raise pytest.UsageError(
            f"Refusing to run tests: database name {database!r} in TEST_DATABASE_URL "
            "does not end with '_test'."
        )
    return url


@pytest.fixture(scope="session")
def engine():
    eng = create_engine(_test_database_url())
    yield eng
    eng.dispose()


@pytest.fixture()
def conn(engine):
    """A connection with temporary copies of the tables the worker uses (only the
    columns it reads or writes); rolled back afterwards."""
    connection = engine.connect()
    transaction = connection.begin()
    # Temporary tables hide any real tables of the same name for this connection.
    # Only the columns the worker reads or writes (SDS Table 47).
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE recordings ("
            " id uuid PRIMARY KEY,"
            " organization_id uuid,"
            " meeting_id uuid,"
            " source text,"
            " file_path text,"
            " format text,"
            " status text NOT NULL,"
            " failed_stage text,"
            " error_message text,"
            " processed_at timestamptz,"
            " file_deleted_at timestamptz"
            ") ON COMMIT DROP"
        )
    )
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE meetings ("
            " id uuid PRIMARY KEY,"
            " organization_id uuid NOT NULL,"
            " organizer_id uuid,"
            " title text NOT NULL DEFAULT 'Meeting',"
            " language text NOT NULL"
            ") ON COMMIT DROP"
        )
    )
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE transcript_segments ("
            " id bigserial PRIMARY KEY,"
            " organization_id uuid NOT NULL,"
            " meeting_id uuid NOT NULL,"
            " seq int NOT NULL,"
            " speaker_label text,"
            " speaker_user_id uuid,"
            " start_ms int NOT NULL,"
            " end_ms int NOT NULL,"
            " text text NOT NULL,"
            " language text,"
            " confidence float,"
            " is_overlap boolean NOT NULL,"
            " UNIQUE (meeting_id, seq)"
            ") ON COMMIT DROP"
        )
    )
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE speaker_mappings ("
            " meeting_id uuid NOT NULL,"
            " speaker_label text NOT NULL,"
            " organization_id uuid NOT NULL,"
            " user_id uuid,"
            " confirmed boolean NOT NULL,"
            " PRIMARY KEY (meeting_id, speaker_label)"
            ") ON COMMIT DROP"
        )
    )
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE processing_jobs ("
            " id uuid PRIMARY KEY,"
            " organization_id uuid,"
            " recording_id uuid NOT NULL,"
            " stage text NOT NULL,"
            " state text NOT NULL,"
            " attempts int NOT NULL DEFAULT 0,"
            " started_at timestamptz,"
            " finished_at timestamptz,"
            " error text,"
            " model_info jsonb,"
            " timings jsonb,"
            " created_at timestamptz"
            ") ON COMMIT DROP"
        )
    )
    for table in _ANALYSIS_TABLES:
        connection.execute(text(f"CREATE TEMPORARY TABLE {table} ON COMMIT DROP"))
    yield connection
    transaction.rollback()
    connection.close()


# The tables the analysis stage reads and writes (Step 4b), with the columns it uses.
_ANALYSIS_TABLES = [
    "organizations (id uuid PRIMARY KEY, retention_days int NOT NULL)",
    "recording_tracks (id uuid PRIMARY KEY, organization_id uuid NOT NULL,"
    " recording_id uuid NOT NULL, user_id uuid, file_path text, offset_ms int NOT NULL DEFAULT 0,"
    " complete boolean NOT NULL DEFAULT true)",
    "audit_events (id bigserial PRIMARY KEY, organization_id uuid NOT NULL, actor_id uuid,"
    " action text NOT NULL, object_type text NOT NULL, object_id text,"
    " object_label text NOT NULL, details jsonb, created_at timestamptz NOT NULL)",
    "notifications (id uuid PRIMARY KEY, organization_id uuid NOT NULL,"
    " user_id uuid NOT NULL, type text NOT NULL, message text NOT NULL, meeting_id uuid,"
    " created_at timestamptz NOT NULL)",
    "users (id uuid PRIMARY KEY, organization_id uuid NOT NULL, name text NOT NULL,"
    " role text NOT NULL, status text NOT NULL)",
    "meeting_participants (meeting_id uuid NOT NULL, user_id uuid NOT NULL,"
    " organization_id uuid NOT NULL)",
    "analysis_results (id uuid PRIMARY KEY, organization_id uuid NOT NULL,"
    " meeting_id uuid NOT NULL, run_number int NOT NULL, is_current boolean NOT NULL,"
    " summary text NOT NULL, language text NOT NULL, model_name text NOT NULL,"
    " model_version text NOT NULL, prompt_version text NOT NULL, created_at timestamptz)",
    "decisions (id uuid PRIMARY KEY, organization_id uuid NOT NULL, analysis_id uuid NOT NULL,"
    " statement text NOT NULL)",
    "risks (id uuid PRIMARY KEY, organization_id uuid NOT NULL, analysis_id uuid NOT NULL,"
    " description text NOT NULL, raised_by_label text)",
    "source_refs (id bigserial PRIMARY KEY, organization_id uuid NOT NULL,"
    " item_type text NOT NULL, item_id uuid NOT NULL, segment_id bigint NOT NULL)",
    "tasks (id uuid PRIMARY KEY, organization_id uuid NOT NULL, meeting_id uuid NOT NULL,"
    " analysis_id uuid, title text NOT NULL, description text, owner_id uuid,"
    " suggested_owner_id uuid, owner_reason text, owner_candidates jsonb,"
    " owner_needed boolean NOT NULL, due_date date, status text NOT NULL,"
    " origin text NOT NULL, created_at timestamptz, updated_at timestamptz)",
    "task_history (id bigserial PRIMARY KEY, organization_id uuid NOT NULL,"
    " task_id uuid NOT NULL, action text NOT NULL)",
]
