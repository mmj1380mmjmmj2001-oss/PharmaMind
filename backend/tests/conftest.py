"""Shared pytest configuration and fixtures.

Tests run against TEST_DATABASE_URL, never against the normal development
database. The database name must end with "_test" as an extra safeguard.
"""

import os
from collections.abc import Generator
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import text
from sqlalchemy.engine import make_url

BACKEND_DIR = Path(__file__).resolve().parents[1]
_file_values = dotenv_values(BACKEND_DIR / ".env")
_test_database_url = os.getenv("TEST_DATABASE_URL") or _file_values.get("TEST_DATABASE_URL")

if not _test_database_url:
    raise RuntimeError(
        "TEST_DATABASE_URL is not configured. Copy backend/.env.example to "
        "backend/.env and fill in the test database connection."
    )

_test_db_name = make_url(_test_database_url).database or ""
if not _test_db_name.endswith("_test"):
    raise RuntimeError(
        "Refusing to run tests: TEST_DATABASE_URL must point to a database "
        "whose name ends with '_test'."
    )

# These must be set before importing the application's settings and engine.
os.environ["DATABASE_URL"] = _test_database_url
os.environ["APP_ENV"] = "test"
os.environ.setdefault("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def apply_migrations() -> None:
    """Apply all Alembic migrations to the test database once per test run."""

    alembic_config = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_config, "head")


def _clear_all_tables() -> None:
    with engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE TABLE rate_limit_buckets, loyalty_transactions, "
                "marketplace_inquiries, marketplace_listings, "
                "integration_api_keys, customers, suppliers, stock_movements, "
                "inventory_batches, user_sessions, users, products, pharmacies "
                "RESTART IDENTITY CASCADE"
            )
        )


@pytest.fixture(autouse=True)
def empty_database(apply_migrations: None) -> Generator[None, None, None]:
    """Give every test a clean database and leave it clean afterwards."""

    _clear_all_tables()
    yield
    _clear_all_tables()


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db() -> Generator[Session, None, None]:
    """Direct database session for assertions inside tests."""

    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
