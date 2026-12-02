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
    """A connection with a temporary processing_jobs table; rolled back afterwards."""
    connection = engine.connect()
    transaction = connection.begin()
    # Temporary tables hide any real tables of the same name for this connection.
    # Only the columns the worker reads or writes (SDS Table 47).
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE recordings ("
            " id uuid PRIMARY KEY,"
            " status text NOT NULL,"
            " failed_stage text,"
            " error_message text"
            ") ON COMMIT DROP"
        )
    )
    connection.execute(
        text(
            "CREATE TEMPORARY TABLE processing_jobs ("
            " id uuid PRIMARY KEY,"
            " recording_id uuid NOT NULL,"
            " stage text NOT NULL,"
            " state text NOT NULL,"
            " attempts int NOT NULL DEFAULT 0,"
            " started_at timestamptz,"
            " finished_at timestamptz,"
            " error text"
            ") ON COMMIT DROP"
        )
    )
    yield connection
    transaction.rollback()
    connection.close()
