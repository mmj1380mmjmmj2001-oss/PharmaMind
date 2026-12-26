"""Tests for registration, login, logout, sessions, and related security rules."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import hash_session_token, verify_password
from app.models import Pharmacy, User, UserRole, UserSession

REGISTER_PAYLOAD = {
    "pharmacy_name": "داروخانه سلامت",
    "license_number": "۱۲۳۴۵",
    "owner_full_name": "سارا محمدی",
    "mobile_number": "۰۹۱۲۳۴۵۶۷۸۹",
    "password": "SecurePass123",
}


def register(client: TestClient, **overrides: str) -> object:
    payload = {**REGISTER_PAYLOAD, **overrides}
    return client.post("/api/v1/auth/register", json=payload)


def test_register_creates_owner_pharmacy_and_secure_session(
    client: TestClient, db: Session
) -> None:
    response = register(client)

    assert response.status_code == 201
    body = response.json()
    assert body["role"] == "owner"
    assert body["full_name"] == "سارا محمدی"
    assert body["mobile_number"] == "09123456789"
    assert body["is_active"] is True
    assert body["pharmacy"]["name"] == "داروخانه سلامت"
    assert body["pharmacy"]["license_number"] == "۱۲۳۴۵"
    assert "password" not in body
    assert "password_hash" not in body

    settings = get_settings()
    set_cookie = response.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie
    assert "path=/" in set_cookie
    assert "secure" not in set_cookie  # Local/test HTTP does not use Secure.

    raw_token = response.cookies.get(settings.session_cookie_name)
    assert raw_token

    pharmacy = db.scalars(select(Pharmacy)).one()
    user = db.scalars(select(User)).one()
    user_session = db.scalars(select(UserSession)).one()

    assert user.pharmacy_id == pharmacy.id
    assert user.role is UserRole.OWNER
    assert user.password_hash != REGISTER_PAYLOAD["password"]
    assert user.password_hash.startswith("$argon2id$")
    assert verify_password(user.password_hash, REGISTER_PAYLOAD["password"])
    assert user_session.user_id == user.id
    assert user_session.token_hash == hash_session_token(raw_token)
    assert user_session.token_hash != raw_token
    assert user_session.revoked_at is None


def test_register_rejects_duplicate_mobile_in_another_format(
    client: TestClient, db: Session
) -> None:
    assert register(client).status_code == 201

    duplicate = register(client, mobile_number="+98 912 345 6789")

    assert duplicate.status_code == 409
    assert "قبلاً ثبت شده" in duplicate.json()["detail"]
    assert len(db.scalars(select(Pharmacy)).all()) == 1
    assert len(db.scalars(select(User)).all()) == 1
    assert len(db.scalars(select(UserSession)).all()) == 1


def test_register_validates_mobile_and_password(client: TestClient, db: Session) -> None:
    invalid_mobile = register(client, mobile_number="12345")
    weak_password = register(client, password="abcdefgh")
    short_password = register(client, password="a1b2")

    assert invalid_mobile.status_code == 422
    assert weak_password.status_code == 422
    assert short_password.status_code == 422
    assert db.scalars(select(User)).all() == []
    assert db.scalars(select(Pharmacy)).all() == []


def test_register_ignores_privilege_escalation_fields(
    client: TestClient, db: Session
) -> None:
    response = register(client, role="super_admin", is_active="false")

    assert response.status_code == 201
    assert response.json()["role"] == "owner"
    user = db.scalars(select(User)).one()
    assert user.role is UserRole.OWNER
    assert user.is_active is True


def test_me_requires_a_session(client: TestClient) -> None:
    response = client.get("/api/v1/auth/me")

    assert response.status_code == 401
    assert "نشست" in response.json()["detail"]


def test_login_me_and_logout_flow(client: TestClient, db: Session) -> None:
    assert register(client).status_code == 201

    logout_response = client.post("/api/v1/auth/logout")
    assert logout_response.status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401

    wrong_password = client.post(
        "/api/v1/auth/login",
        json={"mobile_number": "09123456789", "password": "WrongPass123"},
    )
    assert wrong_password.status_code == 401
    assert wrong_password.json()["detail"] == "شماره موبایل یا رمز عبور نادرست است."

    unknown_mobile = client.post(
        "/api/v1/auth/login",
        json={"mobile_number": "09999999999", "password": "SecurePass123"},
    )
    assert unknown_mobile.status_code == 401
    assert unknown_mobile.json()["detail"] == "شماره موبایل یا رمز عبور نادرست است."

    login_response = client.post(
        "/api/v1/auth/login",
        json={"mobile_number": "+98 912 345 6789", "password": "SecurePass123"},
    )
    assert login_response.status_code == 200
    assert login_response.json()["role"] == "owner"
    assert login_response.json()["mobile_number"] == "09123456789"
    assert "httponly" in login_response.headers.get("set-cookie", "").lower()

    me_response = client.get("/api/v1/auth/me")
    assert me_response.status_code == 200
    assert me_response.json() == login_response.json()

    db.expire_all()
    user = db.scalars(select(User)).one()
    assert user.last_login_at is not None


def test_logout_revokes_session_on_the_server(client: TestClient, db: Session) -> None:
    registration = register(client)
    raw_token = registration.cookies.get(get_settings().session_cookie_name)
    assert raw_token

    assert client.post("/api/v1/auth/logout").status_code == 204

    # Put the old cookie back to prove the server rejected it, not just the browser.
    client.cookies.set(get_settings().session_cookie_name, raw_token)
    assert client.get("/api/v1/auth/me").status_code == 401

    db.expire_all()
    user_session = db.scalars(select(UserSession)).one()
    assert user_session.revoked_at is not None


def test_expired_session_is_rejected(client: TestClient, db: Session) -> None:
    registration = register(client)
    raw_token = registration.cookies.get(get_settings().session_cookie_name)
    assert raw_token

    db.execute(
        update(UserSession).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    db.commit()

    client.cookies.set(get_settings().session_cookie_name, raw_token)
    assert client.get("/api/v1/auth/me").status_code == 401


def test_disabled_user_cannot_use_existing_session_or_log_in(
    client: TestClient, db: Session
) -> None:
    assert register(client).status_code == 201

    db.execute(update(User).values(is_active=False))
    db.commit()

    assert client.get("/api/v1/auth/me").status_code == 401

    login_response = client.post(
        "/api/v1/auth/login",
        json={"mobile_number": "09123456789", "password": "SecurePass123"},
    )
    assert login_response.status_code == 401
    assert login_response.json()["detail"] == "شماره موبایل یا رمز عبور نادرست است."
    assert len(db.scalars(select(UserSession)).all()) == 1


def test_cross_origin_state_changing_request_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/login",
        json={"mobile_number": "09123456789", "password": "SecurePass123"},
        headers={"Origin": "https://evil.example"},
    )

    assert response.status_code == 403
    assert "مبدأ نامعتبر" in response.json()["detail"]


def test_allowed_origin_can_log_in(client: TestClient) -> None:
    assert register(client).status_code == 201

    response = client.post(
        "/api/v1/auth/login",
        json={"mobile_number": "09123456789", "password": "SecurePass123"},
        headers={"Origin": "http://localhost:5173"},
    )

    assert response.status_code == 200


def test_auth_responses_are_not_cached(client: TestClient) -> None:
    registration = register(client)

    assert registration.headers["cache-control"] == "no-store"
    assert client.get("/api/v1/auth/me").headers["cache-control"] == "no-store"


def test_production_settings_require_secure_cookies() -> None:
    production = Settings(
        app_env="production",
        database_url="postgresql+psycopg://user:pass@localhost/example",
        _env_file=None,
    )
    assert production.session_cookie_secure is True
