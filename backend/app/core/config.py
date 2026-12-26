"""Application settings loaded from environment variables and backend/.env."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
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
    app_version: str = "0.2.0"
    api_v1_prefix: str = "/api/v1"

    # SQLAlchemy connection URL, for example:
    # postgresql+psycopg://user:password@localhost:5432/pharmamind
    database_url: str

    # Used only by the automated tests. The database name must end in "_test".
    test_database_url: str | None = None

    # Authentication session settings.
    session_cookie_name: str = "pm_session"
    session_ttl_hours: int = Field(default=168, ge=1, le=720)

    # Comma-separated browser origins allowed to send state-changing requests.
    # Same-origin requests are always allowed automatically.
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def session_cookie_secure(self) -> bool:
        """Require HTTPS for the session cookie in production."""

        return self.app_env == "production"

    @property
    def allowed_origin_set(self) -> set[str]:
        """Normalized set of explicitly allowed browser origins."""

        return {
            origin.strip().rstrip("/")
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        }


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance so .env is parsed only once."""

    return Settings()
