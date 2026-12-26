"""Registration, login, and session business rules."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.phone import normalize_iranian_mobile
from app.core.rate_limit import clear_bucket, enforce_limit
from app.core.security import (
    generate_session_token,
    hash_password,
    hash_session_token,
    password_needs_rehash,
    verify_password,
)
from app.models import Pharmacy, User, UserRole, UserSession
from app.schemas.auth import LoginRequest, RegisterRequest


class AuthServiceError(Exception):
    """Base class for expected authentication failures."""


class MobileAlreadyRegisteredError(AuthServiceError):
    """Raised when an account with the same mobile number already exists."""


class InvalidCredentialsError(AuthServiceError):
    """Raised for any failed login without revealing which field was wrong."""


@dataclass(frozen=True, slots=True)
class AuthContext:
    """The authenticated user and the session used for the current request."""

    user: User
    session: UserSession


@lru_cache(maxsize=1)
def _dummy_password_hash() -> str:
    """A valid hash used to equalize work when a login mobile number is unknown."""

    return hash_password("not-a-real-user-password-2026")


def _create_session(db: Session, user: User, now: datetime | None = None) -> str:
    """Add a new session row and return the raw token for the cookie."""

    settings = get_settings()
    issued_at = now or datetime.now(UTC)
    raw_token = generate_session_token()
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=hash_session_token(raw_token),
            expires_at=issued_at + timedelta(hours=settings.session_ttl_hours),
        )
    )
    return raw_token


def register_pharmacy(
    db: Session, data: RegisterRequest, client_ip: str = "unknown"
) -> tuple[User, str]:
    """Create a pharmacy, its owner account, and a login session atomically."""

    settings = get_settings()
    enforce_limit(
        db,
        scope="register-ip",
        identifier=client_ip,
        limit=settings.rate_limit_register_per_ip,
        window_seconds=settings.rate_limit_register_window_seconds,
        enabled=settings.rate_limit_enabled,
    )

    mobile_number = normalize_iranian_mobile(data.mobile_number)

    existing_user_id = db.scalar(select(User.id).where(User.mobile_number == mobile_number))
    if existing_user_id is not None:
        raise MobileAlreadyRegisteredError

    password_hash = hash_password(data.password)
    now = datetime.now(UTC)

    pharmacy = Pharmacy(name=data.pharmacy_name, license_number=data.license_number)
    owner = User(
        pharmacy=pharmacy,
        full_name=data.owner_full_name,
        mobile_number=mobile_number,
        password_hash=password_hash,
        role=UserRole.OWNER,
        is_active=True,
        last_login_at=now,
    )
    db.add(owner)

    try:
        db.flush()  # Assign IDs before creating the session row.
        raw_token = _create_session(db, owner, now)
        db.commit()
    except IntegrityError as exc:
        # Handles two simultaneous registrations with the same mobile number.
        db.rollback()
        raise MobileAlreadyRegisteredError from exc

    return owner, raw_token


def authenticate_user(
    db: Session, data: LoginRequest, client_ip: str = "unknown"
) -> tuple[User, str]:
    """Verify credentials, create a session, and return the user and raw token."""

    settings = get_settings()
    enabled = settings.rate_limit_enabled
    window_seconds = settings.rate_limit_login_window_seconds
    enforce_limit(
        db,
        scope="login-ip",
        identifier=client_ip,
        limit=settings.rate_limit_login_per_ip,
        window_seconds=window_seconds,
        enabled=enabled,
    )

    mobile_number = normalize_iranian_mobile(data.mobile_number)
    # Failed attempts are counted per normalized mobile number; a successful
    # login below clears the bucket so only failures consume the allowance.
    enforce_limit(
        db,
        scope="login-mobile",
        identifier=mobile_number,
        limit=settings.rate_limit_failed_logins_per_mobile,
        window_seconds=window_seconds,
        enabled=enabled,
    )

    user = db.scalar(
        select(User).options(joinedload(User.pharmacy)).where(User.mobile_number == mobile_number)
    )

    if user is None:
        # Perform a real Argon2 verification so unknown numbers take similar time.
        verify_password(_dummy_password_hash(), data.password)
        raise InvalidCredentialsError

    if not verify_password(user.password_hash, data.password) or not user.is_active:
        raise InvalidCredentialsError

    if enabled:
        clear_bucket(db, scope="login-mobile", identifier=mobile_number)

    now = datetime.now(UTC)
    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(data.password)
    user.last_login_at = now

    raw_token = _create_session(db, user, now)
    db.commit()
    return user, raw_token


def resolve_session(db: Session, raw_token: str | None) -> AuthContext | None:
    """Return the active user for a cookie token, or None when invalid/expired."""

    if not raw_token:
        return None

    now = datetime.now(UTC)
    user_session = db.scalar(
        select(UserSession).where(
            UserSession.token_hash == hash_session_token(raw_token),
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
    )
    if user_session is None or not user_session.user.is_active:
        return None

    return AuthContext(user=user_session.user, session=user_session)


def revoke_session(db: Session, raw_token: str | None) -> None:
    """Mark the matching session as revoked. Unknown tokens are ignored safely."""

    if not raw_token:
        return

    user_session = db.scalar(
        select(UserSession).where(
            UserSession.token_hash == hash_session_token(raw_token),
            UserSession.revoked_at.is_(None),
        )
    )
    if user_session is None:
        return

    user_session.revoked_at = datetime.now(UTC)
    db.commit()
