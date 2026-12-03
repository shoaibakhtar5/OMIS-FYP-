"""Shared pytest fixtures for all OMIS backend tests.

Uses a real PostgreSQL test database (TEST_DATABASE_URL env var).
Every test function gets a fresh transaction that is rolled back after the test,
so tests are isolated without recreating tables.
"""

import os
import uuid
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.database import Base, get_db
from app.core.enums import OrganizationStatus, TokenPurpose, UserRole, UserStatus
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
)
from app.main import app
from app.models.tenant import AuthToken, Organization, User

# ---------------------------------------------------------------------------
# Test database URL (must point to a real PostgreSQL instance – not SQLite)
# ---------------------------------------------------------------------------


def check_test_database_url(url: str | None) -> str:
    """Refuse to run the tests against anything but a dedicated test database.

    The session drops all tables at the end (see `tables`), so a wrong URL could
    destroy real data. Rules: TEST_DATABASE_URL must be set (no default), and the
    database name must end with "_test". The error never shows the password.
    """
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


# Only used to fill Settings in tests; the database itself is reached through the
# `engine` fixture, which checks the URL first.
_SETTINGS_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://not-set@localhost/omis_test"
)

# ---------------------------------------------------------------------------
# Session-scoped engine & table creation
# ---------------------------------------------------------------------------


@pytest.fixture(scope="session")
def engine():
    """Create the SQLAlchemy engine once for the whole test session.

    The URL is checked here, not when conftest.py loads, so tests that need no
    database (pure unit tests) run without TEST_DATABASE_URL. Every test that
    touches the database goes through this fixture, so none can reach a database
    whose name does not end with "_test".
    """
    url = check_test_database_url(os.environ.get("TEST_DATABASE_URL"))
    eng = create_engine(url, echo=False)
    yield eng
    eng.dispose()


@pytest.fixture(scope="session")
def tables(engine):
    """Create all tables before tests run; drop them after the session ends."""
    Base.metadata.create_all(engine)
    yield
    Base.metadata.drop_all(engine)


# ---------------------------------------------------------------------------
# Function-scoped DB session using SAVEPOINT for rollback isolation
# ---------------------------------------------------------------------------


@pytest.fixture()
def db(engine, tables) -> Generator[Session, None, None]:  # noqa: ARG001
    """Provide a DB session that rolls back all changes after each test."""
    connection = engine.connect()
    transaction = connection.begin()
    TestSessionLocal = sessionmaker(bind=connection, autocommit=False, autoflush=True)
    session = TestSessionLocal()
    # Nested savepoint so inner commits don't flush to the outer transaction
    nested = connection.begin_nested()

    yield session

    session.close()
    if nested.is_active:
        nested.rollback()
    transaction.rollback()
    connection.close()


# ---------------------------------------------------------------------------
# Settings override (short tokens for tests)
# ---------------------------------------------------------------------------


@pytest.fixture()
def settings() -> Settings:
    return Settings(
        database_url=_SETTINGS_DATABASE_URL,
        jwt_secret="test-secret-key-32-chars-minimum!",
        access_token_minutes=30,
        refresh_token_days=7,
        login_max_failed_attempts=5,
        login_lockout_minutes=15,
        login_rate_limit_requests=10,
        login_rate_limit_window_seconds=60,
        inactivity_timeout_minutes=30,
        inactivity_touch_interval_seconds=60,
        password_reset_minutes=60,
        invitation_token_days=7,
        frontend_app_url="http://localhost:5173",
        smtp_host=None,
        smtp_port=587,
        smtp_username=None,
        smtp_password=None,
        smtp_from_email="noreply@omis.test",
        environment="test",
    )


# ---------------------------------------------------------------------------
# TestClient with DB override
# ---------------------------------------------------------------------------


@pytest.fixture()
def client(db: Session, settings: Settings) -> TestClient:
    """FastAPI TestClient with the test DB injected."""

    def override_get_db():
        yield db

    from app.core.config import get_settings

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: settings
    # Also reset the rate limiter so each test starts clean
    from app.core.rate_limit import _default_login_rate_limiter

    _default_login_rate_limiter.reset()
    with TestClient(app, raise_server_exceptions=True) as c:
        yield c
    app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Factory helpers
# ---------------------------------------------------------------------------


def _create_org_and_admin(db: Session, settings: Settings) -> tuple[Organization, User, str, str]:
    """Create an ACTIVE test organization with its CEO, who manages it (docs/ISSUES.md
    #23), and return (org, ceo, access_token, raw_refresh_token)."""
    email = f"admin-{uuid.uuid4().hex[:6]}@testcorp.com"
    org = Organization(
        id=uuid.uuid4(),
        name="Test Corp",
        status=OrganizationStatus.ACTIVE,
        contact_name="Test Admin",
        contact_email=email,
    )
    db.add(org)
    db.flush()

    admin = User(
        id=uuid.uuid4(),
        organization_id=org.id,
        name="Test Admin",
        email=email,
        role=UserRole.CEO,
        status=UserStatus.ACTIVE,
        password_hash=hash_password("Admin123!"),
    )
    db.add(admin)
    db.flush()

    session_id = uuid.uuid4()
    access_token = create_access_token(
        user_id=admin.id,
        organization_id=org.id,
        role=admin.role,
        session_id=session_id,
        settings=settings,
    )
    # Create a refresh token so session inactivity checks pass
    from datetime import UTC, datetime, timedelta

    from app.core.enums import TokenPurpose
    from app.core.security import hash_token

    raw_refresh = generate_opaque_token()
    token_row = AuthToken(
        id=uuid.uuid4(),
        organization_id=org.id,
        user_id=admin.id,
        purpose=TokenPurpose.REFRESH,
        token_hash=hash_token(raw_refresh),
        expires_at=datetime.now(UTC) + timedelta(days=7),
        session_id=session_id,
        last_used_at=datetime.now(UTC),  # prevent inactivity timeout
    )
    db.add(token_row)
    db.flush()
    return org, admin, access_token, raw_refresh


def _create_platform_admin(
    db: Session, settings: Settings, *, password: str = "Admin123!"
) -> tuple[User, str]:
    """The platform Super Admin: no organization (docs/ISSUES.md #23)."""
    from datetime import UTC, datetime, timedelta

    admin = User(
        id=uuid.uuid4(),
        organization_id=None,
        name="Platform Admin",
        email=f"platform-{uuid.uuid4().hex[:6]}@omis-platform.org",
        role=UserRole.SUPER_ADMIN,
        status=UserStatus.ACTIVE,
        password_hash=hash_password(password),
    )
    db.add(admin)
    db.flush()
    session_id = uuid.uuid4()
    token = create_access_token(
        user_id=admin.id,
        organization_id=None,
        role=admin.role,
        session_id=session_id,
        settings=settings,
    )
    db.add(
        AuthToken(
            id=uuid.uuid4(),
            organization_id=None,
            user_id=admin.id,
            purpose=TokenPurpose.REFRESH,
            token_hash=hash_token(generate_opaque_token()),
            expires_at=datetime.now(UTC) + timedelta(days=7),
            session_id=session_id,
            last_used_at=datetime.now(UTC),
        )
    )
    db.flush()
    return admin, token


@pytest.fixture()
def platform_admin(db: Session, settings: Settings) -> tuple[User, str]:
    """Fixture: (platform Super Admin, access_token)."""
    return _create_platform_admin(db, settings)


def _create_user(
    db: Session,
    settings: Settings,
    org_id: uuid.UUID,
    role: UserRole,
    *,
    email: str | None = None,
    password: str = "User1234!",
    status: UserStatus = UserStatus.ACTIVE,
) -> tuple[User, str]:
    """Create a user in an org and return (user, access_token)."""
    user = User(
        id=uuid.uuid4(),
        organization_id=org_id,
        name=f"Test {role.value}",
        email=email or f"{role.value.lower()}-{uuid.uuid4().hex[:6]}@testcorp.com",
        role=role,
        status=status,
        password_hash=hash_password(password),
    )
    db.add(user)
    db.flush()

    session_id = uuid.uuid4()
    access_token = create_access_token(
        user_id=user.id,
        organization_id=org_id,
        role=user.role,
        session_id=session_id,
        settings=settings,
    )
    # Refresh token so inactivity checks pass
    from datetime import UTC, datetime, timedelta

    from app.core.enums import TokenPurpose
    from app.core.security import hash_token

    raw_refresh = generate_opaque_token()
    token_row = AuthToken(
        id=uuid.uuid4(),
        organization_id=org_id,
        user_id=user.id,
        purpose=TokenPurpose.REFRESH,
        token_hash=hash_token(raw_refresh),
        expires_at=datetime.now(UTC) + timedelta(days=7),
        session_id=session_id,
        last_used_at=datetime.now(UTC),
    )
    db.add(token_row)
    db.flush()
    return user, access_token


@pytest.fixture()
def org_and_admin(db: Session, settings: Settings):
    """Fixture: (org, admin_user, access_token, raw_refresh_token)."""
    return _create_org_and_admin(db, settings)


@pytest.fixture()
def auth_headers(org_and_admin):
    """Fixture: Authorization headers for the Super Admin."""
    _, _, access_token, _ = org_and_admin
    return {"Authorization": f"Bearer {access_token}"}
