"""Hashed, revocable read-only API keys for external integrations.

Only a SHA-256 hash of the random 256-bit token is stored. The plaintext is
returned once at creation. Keys grant read-only access to alerts and inventory
analysis for the issuing pharmacy and can be revoked immediately.
"""

import hashlib
import secrets
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.growth import (
    API_KEY_PREFIX_DISPLAY_LENGTH,
    API_KEY_SCOPES,
    API_KEY_TOKEN_PREFIX,
    MAX_ACTIVE_API_KEYS_PER_PHARMACY,
)
from app.core.rate_limit import enforce_limit
from app.models import IntegrationApiKey, User
from app.schemas.integrations import ApiKeyCreateOut, ApiKeyCreateRequest, ApiKeyOut


class IntegrationServiceError(Exception):
    """Base class for expected integration-key failures."""


class InvalidApiKeyError(IntegrationServiceError):
    """The bearer token is missing, malformed, unknown, or revoked."""


class ApiKeyNotFoundError(IntegrationServiceError):
    """The key does not exist in the signed-in pharmacy."""


class ApiKeyLimitError(IntegrationServiceError):
    """The pharmacy already has the maximum number of active keys."""


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def api_key_out(row: IntegrationApiKey) -> ApiKeyOut:
    """Safe key metadata; never includes the plaintext or stored hash."""

    return ApiKeyOut(
        id=row.id,
        name=row.name,
        key_prefix=row.key_prefix,
        scopes=list(API_KEY_SCOPES),
        is_active=row.revoked_at is None,
        created_by_name=row.created_by.full_name,
        last_used_at=row.last_used_at,
        revoked_at=row.revoked_at,
        created_at=row.created_at,
    )


def list_api_keys(db: Session, pharmacy_id: UUID) -> list[ApiKeyOut]:
    """List integration keys issued by one pharmacy, newest first."""

    rows = list(
        db.scalars(
            select(IntegrationApiKey)
            .options(joinedload(IntegrationApiKey.created_by))
            .where(IntegrationApiKey.pharmacy_id == pharmacy_id)
            .order_by(
                IntegrationApiKey.created_at.desc(),
                IntegrationApiKey.id.desc(),
            )
        ).all()
    )
    return [api_key_out(row) for row in rows]


def create_api_key(
    db: Session,
    pharmacy_id: UUID,
    user: User,
    data: ApiKeyCreateRequest,
) -> ApiKeyCreateOut:
    """Issue one new read-only key; the plaintext is returned only here."""

    active_count = db.scalar(
        select(func.count())
        .select_from(IntegrationApiKey)
        .where(
            IntegrationApiKey.pharmacy_id == pharmacy_id,
            IntegrationApiKey.revoked_at.is_(None),
        )
    )
    if (active_count or 0) >= MAX_ACTIVE_API_KEYS_PER_PHARMACY:
        raise ApiKeyLimitError

    token = f"{API_KEY_TOKEN_PREFIX}{secrets.token_urlsafe(32)}"
    row = IntegrationApiKey(
        pharmacy_id=pharmacy_id,
        created_by_user_id=user.id,
        created_by=user,
        name=data.name,
        key_prefix=token[:API_KEY_PREFIX_DISPLAY_LENGTH],
        key_hash=_token_hash(token),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return ApiKeyCreateOut(
        id=row.id,
        name=row.name,
        key_prefix=row.key_prefix,
        scopes=list(API_KEY_SCOPES),
        is_active=True,
        created_by_name=user.full_name,
        last_used_at=None,
        revoked_at=None,
        created_at=row.created_at,
        api_key=token,
    )


def revoke_api_key(db: Session, pharmacy_id: UUID, key_id: UUID) -> ApiKeyOut:
    """Revoke a key immediately. Revoking an already-revoked key is idempotent."""

    row = db.scalar(
        select(IntegrationApiKey)
        .options(joinedload(IntegrationApiKey.created_by))
        .where(
            IntegrationApiKey.id == key_id,
            IntegrationApiKey.pharmacy_id == pharmacy_id,
        )
    )
    if row is None:
        raise ApiKeyNotFoundError

    if row.revoked_at is None:
        row.revoked_at = datetime.now(UTC)
        db.commit()
        db.refresh(row)
    return api_key_out(row)


def authenticate_api_key(
    db: Session, authorization: str | None, client_ip: str = "unknown"
) -> IntegrationApiKey:
    """Resolve a Bearer API key, update last_used_at, and reject revoked keys."""

    settings = get_settings()
    enabled = settings.rate_limit_enabled
    window_seconds = settings.rate_limit_integration_window_seconds
    # Per-IP limit runs first so invalid-token guessing is throttled too.
    enforce_limit(
        db,
        scope="integration-ip",
        identifier=client_ip,
        limit=settings.rate_limit_integration_per_ip,
        window_seconds=window_seconds,
        enabled=enabled,
    )

    if not authorization:
        raise InvalidApiKeyError
    parts = authorization.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise InvalidApiKeyError
    token = parts[1].strip()
    if not token.startswith(API_KEY_TOKEN_PREFIX):
        raise InvalidApiKeyError

    row = db.scalar(
        select(IntegrationApiKey).where(
            IntegrationApiKey.key_hash == _token_hash(token),
            IntegrationApiKey.revoked_at.is_(None),
        )
    )
    if row is None:
        raise InvalidApiKeyError

    enforce_limit(
        db,
        scope="integration-key",
        identifier=str(row.id),
        limit=settings.rate_limit_integration_per_key,
        window_seconds=window_seconds,
        enabled=enabled,
    )

    row.last_used_at = datetime.now(UTC)
    db.commit()
    return row
