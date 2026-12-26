"""Request and response schemas for revocable integration API keys."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, StringConstraints, field_serializer

ApiKeyName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
]


class ApiKeyCreateRequest(BaseModel):
    """Label a new read-only external integration key."""

    name: ApiKeyName


class ApiKeyOut(BaseModel):
    """Safe API key metadata. The secret itself is never returned again."""

    id: UUID
    name: str
    key_prefix: str
    scopes: list[str]
    is_active: bool
    created_by_name: str
    last_used_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime

    @field_serializer("last_used_at", "revoked_at", "created_at")
    def serialize_optional_timestamps(self, value: datetime | None) -> datetime | None:
        return value.astimezone(UTC) if value is not None else None


class ApiKeyCreateOut(ApiKeyOut):
    """Newly created key metadata plus the one-time plaintext secret."""

    api_key: str
