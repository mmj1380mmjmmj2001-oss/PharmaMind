"""Application settings loaded from environment variables and backend/.env."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Runtime configuration for the API.

    Secrets live in backend/.env locally and in environment variables in
    deployment. The real .env file is never committed to Git.
    """

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "PharmaMind AI"
    app_env: Literal["development", "test", "production"] = "development"
    app_version: str = "0.1.0"
    api_v1_prefix: str = "/api/v1"

    # SQLAlchemy connection URL, for example:
    # postgresql+psycopg://user:password@localhost:5432/pharmamind
    database_url: str

    # Used only by the automated tests. The database name must end in "_test".
    test_database_url: str | None = None


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance so .env is parsed only once."""

    return Settings()
