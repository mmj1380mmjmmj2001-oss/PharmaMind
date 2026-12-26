"""Authentication request and response schemas."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    StringConstraints,
    field_serializer,
    field_validator,
)

from app.core.phone import normalize_iranian_mobile
from app.core.security import validate_password_policy
from app.models.user import UserRole


class PharmacyOut(BaseModel):
    """Safe, public representation of a pharmacy."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    license_number: str | None


class UserOut(BaseModel):
    """Safe representation of a user. Never includes the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    full_name: str
    mobile_number: str
    role: UserRole
    is_active: bool
    created_at: datetime
    pharmacy: PharmacyOut | None

    @field_serializer("created_at")
    def serialize_created_at(self, value: datetime) -> datetime:
        """Always expose account timestamps in UTC, regardless of database timezone."""

        return value.astimezone(UTC)


class RegisterRequest(BaseModel):
    """Public pharmacy registration creates one pharmacy and its owner account."""

    pharmacy_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=200)
    ]
    license_number: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None
    ) = None
    owner_full_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)
    ]
    mobile_number: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=10, max_length=32)
    ]
    password: Annotated[str, StringConstraints(min_length=8, max_length=128)]

    @field_validator("license_number")
    @classmethod
    def blank_license_becomes_none(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("mobile_number")
    @classmethod
    def valid_mobile(cls, value: str) -> str:
        return normalize_iranian_mobile(value)

    @field_validator("password")
    @classmethod
    def strong_enough_password(cls, value: str) -> str:
        return validate_password_policy(value)


class LoginRequest(BaseModel):
    mobile_number: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=32)
    ]
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]

    @field_validator("mobile_number")
    @classmethod
    def valid_mobile(cls, value: str) -> str:
        return normalize_iranian_mobile(value)
