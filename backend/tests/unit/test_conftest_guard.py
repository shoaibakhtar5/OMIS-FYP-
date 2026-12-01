"""Tests for the test-database guard in tests/conftest.py (protects real data; NFR-MNT-03)."""

import pytest

from tests.conftest import check_test_database_url

OK_URL = "postgresql+psycopg://omis:secret@localhost:5433/omis_test"


def test_accepts_database_name_ending_with_test():
    assert check_test_database_url(OK_URL) == OK_URL


@pytest.mark.parametrize("url", [None, ""])
def test_refuses_when_not_set(url):
    with pytest.raises(pytest.UsageError, match="not set"):
        check_test_database_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+psycopg://omis:secret@localhost:5432/omis",
        "postgresql+psycopg://omis:secret@localhost:5432/omis_testing",
        "postgresql+psycopg://omis:secret@localhost:5432/",
    ],
)
def test_refuses_database_name_without_test_suffix(url):
    with pytest.raises(pytest.UsageError, match="does not end with '_test'") as info:
        check_test_database_url(url)
    assert "secret" not in str(info.value)


def test_refuses_invalid_url():
    with pytest.raises(pytest.UsageError, match="not a valid database URL"):
        check_test_database_url("not a url")
