"""Tests for M7 hardening: rate limits, request caps, headers, prod config."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.config import Settings, get_settings, validate_production_settings
from app.core.rate_limit import RATE_LIMIT_MESSAGE
from app.main import MAX_REQUEST_BODY_MESSAGE
from app.models import (
    IntegrationApiKey,
    Pharmacy,
    RateLimitBucket,
    User,
    UserSession,
)

OWNER_MOBILE = "09121112233"
OWNER_PASSWORD = "SecurePass123"
REGISTER_PAYLOAD = {
    "pharmacy_name": "داروخانه مقاوم",
    "license_number": "۹۸۷۶۵",
    "owner_full_name": "مریم رضایی",
    "mobile_number": OWNER_MOBILE,
    "password": OWNER_PASSWORD,
}


def register(client: TestClient, **overrides: str) -> object:
    payload = {**REGISTER_PAYLOAD, **overrides}
    return client.post("/api/v1/auth/register", json=payload)


def login(client: TestClient, mobile: str, password: str) -> object:
    return client.post(
        "/api/v1/auth/login",
        json={"mobile_number": mobile, "password": password},
    )


def test_failed_logins_are_limited_per_mobile_and_reset_after_window(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert register(client).status_code == 201
    settings = get_settings()
    monkeypatch.setattr(settings, "rate_limit_failed_logins_per_mobile", 2)

    clock = [datetime.now(UTC) + timedelta(seconds=5)]
    monkeypatch.setattr(rate_limit, "_utcnow", lambda: clock[0])

    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401
    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401

    # Even the correct password is rejected while the account is locked out.
    blocked = login(client, OWNER_MOBILE, OWNER_PASSWORD)
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == RATE_LIMIT_MESSAGE
    assert blocked.headers["retry-after"] == "900"
    assert blocked.headers["x-ratelimit-limit"] == "2"
    assert blocked.headers["x-ratelimit-remaining"] == "0"
    assert int(blocked.headers["x-ratelimit-reset"]) == int(
        (clock[0] + timedelta(seconds=900)).timestamp()
    )
    assert blocked.headers["cache-control"] == "no-store"
    assert len(db.scalars(select(UserSession)).all()) == 1

    # Bucket keys are hashed; the raw mobile number is never stored.
    keys = list(db.scalars(select(RateLimitBucket.key)).all())
    assert any(key.startswith("login-mobile:") for key in keys)
    assert any(key.startswith("login-ip:") for key in keys)
    assert all(OWNER_MOBILE not in key for key in keys)

    # After the fixed window expires the same credentials can sign in again.
    clock[0] = clock[0] + timedelta(seconds=900)
    recovered = login(client, OWNER_MOBILE, OWNER_PASSWORD)
    assert recovered.status_code == 200
    assert len(db.scalars(select(UserSession)).all()) == 2


def test_successful_login_resets_failed_attempt_counter(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert register(client).status_code == 201
    monkeypatch.setattr(get_settings(), "rate_limit_failed_logins_per_mobile", 2)

    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401
    assert login(client, OWNER_MOBILE, OWNER_PASSWORD).status_code == 200

    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401
    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401
    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 429


def test_login_requests_are_limited_per_ip(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert register(client).status_code == 201
    monkeypatch.setattr(get_settings(), "rate_limit_login_per_ip", 2)

    assert login(client, "09120000001", "WrongPass123").status_code == 401
    assert login(client, "09120000002", "WrongPass123").status_code == 401
    blocked = login(client, "09120000003", "WrongPass123")

    assert blocked.status_code == 429
    assert blocked.json()["detail"] == RATE_LIMIT_MESSAGE
    assert int(blocked.headers["retry-after"]) >= 1


def test_registration_is_limited_per_ip(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "rate_limit_register_per_ip", 1)

    assert register(client).status_code == 201
    blocked = register(
        client,
        pharmacy_name="داروخانه دوم",
        owner_full_name="علی کریمی",
        mobile_number="09124445566",
    )

    assert blocked.status_code == 429
    assert blocked.json()["detail"] == RATE_LIMIT_MESSAGE
    assert int(blocked.headers["retry-after"]) >= 1
    assert len(db.scalars(select(Pharmacy)).all()) == 1
    assert len(db.scalars(select(User)).all()) == 1


def create_key(client: TestClient, name: str) -> str:
    response = client.post("/api/v1/integrations/api-keys", json={"name": name})
    assert response.status_code == 201
    return response.json()["api_key"]


def test_integration_feed_is_limited_per_key(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert register(client).status_code == 201
    key_one = create_key(client, "سامانه اول")
    key_two = create_key(client, "سامانه دوم")
    settings = get_settings()
    monkeypatch.setattr(settings, "rate_limit_integration_per_key", 2)
    monkeypatch.setattr(settings, "rate_limit_integration_per_ip", 100)

    headers = {"Authorization": f"Bearer {key_one}"}
    assert client.get("/api/v1/integrations/feed/alerts", headers=headers).status_code == 200
    assert client.get("/api/v1/integrations/feed/alerts", headers=headers).status_code == 200

    blocked = client.get("/api/v1/integrations/feed/alerts", headers=headers)
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == RATE_LIMIT_MESSAGE
    assert int(blocked.headers["retry-after"]) >= 1
    assert blocked.headers["x-ratelimit-limit"] == "2"

    # Another key from the same pharmacy has its own bucket.
    other = client.get(
        "/api/v1/integrations/feed/inventory-analysis",
        headers={"Authorization": f"Bearer {key_two}"},
    )
    assert other.status_code == 200
    assert other.json()["analysis_mode"] == "deterministic"


def test_integration_ip_limit_blocks_token_guessing_before_auth(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert register(client).status_code == 201
    valid_key = create_key(client, "سامانه معتبر")
    settings = get_settings()
    monkeypatch.setattr(settings, "rate_limit_integration_per_ip", 2)
    monkeypatch.setattr(settings, "rate_limit_integration_per_key", 100)

    first = client.get(
        "/api/v1/integrations/feed/alerts",
        headers={"Authorization": "Bearer pmk_not-a-real-key"},
    )
    assert first.status_code == 401
    assert first.headers["www-authenticate"] == "Bearer"

    second = client.get("/api/v1/integrations/feed/alerts")
    assert second.status_code == 401
    assert second.headers["www-authenticate"] == "Bearer"

    # The IP allowance is spent, so even a valid key is throttled before use.
    third = client.get(
        "/api/v1/integrations/feed/alerts",
        headers={"Authorization": f"Bearer {valid_key}"},
    )
    assert third.status_code == 429
    assert third.json()["detail"] == RATE_LIMIT_MESSAGE

    db.expire_all()
    assert db.scalar(select(IntegrationApiKey.last_used_at)) is None


def test_rate_limits_can_be_disabled_for_local_diagnostics(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "rate_limit_enabled", False)
    monkeypatch.setattr(settings, "rate_limit_failed_logins_per_mobile", 1)

    assert register(client).status_code == 201
    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401
    assert login(client, OWNER_MOBILE, "WrongPass123").status_code == 401
    assert db.scalars(select(RateLimitBucket)).all() == []


def test_request_body_size_limit_rejects_large_payloads(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "max_request_body_bytes", 64)

    too_large = register(client)
    assert too_large.status_code == 413
    assert too_large.json()["detail"] == MAX_REQUEST_BODY_MESSAGE
    assert too_large.headers["cache-control"] == "no-store"
    assert too_large.headers["x-content-type-options"] == "nosniff"
    assert too_large.headers["permissions-policy"] == "camera=(), microphone=(), geolocation=()"

    # Requests without a body keep working under the same small cap.
    assert client.get("/api/v1/health").status_code == 200


def test_security_headers_and_production_hsts(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    normal = client.get("/api/v1/health")
    assert normal.status_code == 200
    assert normal.headers["permissions-policy"] == "camera=(), microphone=(), geolocation=()"
    assert "strict-transport-security" not in normal.headers

    monkeypatch.setattr(get_settings(), "app_env", "production")
    production = client.get("/api/v1/health")
    assert production.status_code == 200
    assert production.headers["strict-transport-security"] == "max-age=31536000"
    assert production.headers["permissions-policy"] == "camera=(), microphone=(), geolocation=()"


def test_production_settings_reject_non_https_origins() -> None:
    common = {
        "database_url": "postgresql+psycopg://user:pass@localhost/example",
        "_env_file": None,
    }

    insecure = Settings(
        app_env="production",
        allowed_origins="http://localhost:5173",
        **common,
    )
    with pytest.raises(RuntimeError, match="https://"):
        validate_production_settings(insecure)

    secure = Settings(
        app_env="production",
        allowed_origins="https://pharmacy.example, https://admin.pharmacy.example/",
        **common,
    )
    validate_production_settings(secure)

    development = Settings(
        app_env="development",
        allowed_origins="http://localhost:5173",
        **common,
    )
    validate_production_settings(development)
