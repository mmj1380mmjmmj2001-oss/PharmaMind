"""Shared pytest configuration.

Tests run against TEST_DATABASE_URL, never against the normal development
database. The database name must end with "_test" as an extra safeguard.
"""

import os
from collections.abc import Generator
from pathlib import Path

from dotenv import dotenv_values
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

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    with TestClient(app) as test_client:
        yield test_client
