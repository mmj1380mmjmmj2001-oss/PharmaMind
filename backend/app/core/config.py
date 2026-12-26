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
    app_version: str = "0.8.0"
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
    # Same-origin requests are always allowed automatically. In production only
    # https:// origins are accepted.
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Optional built frontend directory (contains index.html and assets/). When
    # set, the API also serves the SPA on the same origin, which avoids CORS and
    # lets one process host the whole application in production.
    frontend_dist_dir: Path | None = None

    # M7 abuse protection: fixed-window limits stored in PostgreSQL so every
    # worker process shares the same counters. Set RATE_LIMIT_ENABLED=false only
    # for local diagnostics or load tests, never in production.
    rate_limit_enabled: bool = True
    rate_limit_login_per_ip: int = Field(default=60, ge=1)
    rate_limit_login_window_seconds: int = Field(default=900, ge=1)
    rate_limit_failed_logins_per_mobile: int = Field(default=10, ge=1)
    rate_limit_register_per_ip: int = Field(default=10, ge=1)
    rate_limit_register_window_seconds: int = Field(default=3600, ge=1)
    rate_limit_integration_per_ip: int = Field(default=120, ge=1)
    rate_limit_integration_per_key: int = Field(default=120, ge=1)
    rate_limit_integration_window_seconds: int = Field(default=60, ge=1)

    # Hard cap checked from Content-Length before route handling. Import files
    # are separately capped at 2 MiB, so 4 MB leaves room for multipart overhead.
    max_request_body_bytes: int = Field(default=4_000_000, ge=1024)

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


def validate_production_settings(settings: Settings) -> None:
    """Reject insecure production configuration before the API starts."""

    if settings.app_env != "production":
        return
    insecure_origins = sorted(
        origin for origin in settings.allowed_origin_set if not origin.startswith("https://")
    )
    if insecure_origins:
        raise RuntimeError(
            "Production ALLOWED_ORIGINS must contain only https:// origins. "
            "Update backend/.env or the environment variables before starting."
        )


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance so .env is parsed only once."""

    return Settings()
