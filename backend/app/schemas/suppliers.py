"""Request and response schemas for the pharmacy supplier directory."""

import re
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    StringConstraints,
    field_serializer,
    field_validator,
    model_validator,
)

from app.core.text import normalize_digits

SupplierStatus = Literal["active", "archived", "all"]

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PHONE_PATTERN = re.compile(r"^\+?\d{7,15}$")
_PHONE_SEPARATORS = re.compile(r"[\s\-()]")

NameField = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)]
OptionalLabel = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
OptionalPhone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)]
OptionalEmail = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
OptionalAddress = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]
OptionalNotes = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


def _blank_to_none(value: str | None) -> str | None:
    return value or None


def _normalize_phone(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    digits = normalize_digits(value).strip()
    compact = _PHONE_SEPARATORS.sub("", digits)
    if not _PHONE_PATTERN.fullmatch(compact):
        raise ValueError("شماره تماس معتبر وارد کنید (۷ تا ۱۵ رقم، با امکان کد کشور).")
    return compact


def _normalize_email(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    email = value.strip()
    if not _EMAIL_PATTERN.fullmatch(email):
        raise ValueError("نشانی ایمیل معتبر وارد کنید.")
    return email


class SupplierCreateRequest(BaseModel):
    """Create a supplier directory entry inside the signed-in pharmacy."""

    name: NameField
    contact_name: OptionalLabel | None = None
    phone: OptionalPhone | None = None
    email: OptionalEmail | None = None
    address: OptionalAddress | None = None
    notes: OptionalNotes | None = None

    @field_validator("contact_name", "address", "notes")
    @classmethod
    def optional_text_blank_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, value: str | None) -> str | None:
        return _normalize_phone(value)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str | None) -> str | None:
        return _normalize_email(value)


class SupplierUpdateRequest(BaseModel):
    """Partially edit or archive/restore a supplier."""

    name: NameField | None = None
    contact_name: OptionalLabel | None = None
    phone: OptionalPhone | None = None
    email: OptionalEmail | None = None
    address: OptionalAddress | None = None
    notes: OptionalNotes | None = None
    is_archived: bool | None = None

    @field_validator("contact_name", "address", "notes")
    @classmethod
    def optional_text_blank_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, value: str | None) -> str | None:
        return _normalize_phone(value)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str | None) -> str | None:
        return _normalize_email(value)

    @model_validator(mode="after")
    def validate_explicit_changes(self) -> "SupplierUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("حداقل یک مورد برای ویرایش مشخص کنید.")
        for field_name in ("name", "is_archived"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError("مقدار این فیلد نمی‌تواند خالی باشد.")
        return self


class SupplierOut(BaseModel):
    """Safe supplier representation without tenant or internal IDs."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    contact_name: str | None
    phone: str | None
    email: str | None
    address: str | None
    notes: str | None
    is_archived: bool
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def serialize_timestamps(self, value: datetime) -> datetime:
        return value.astimezone(UTC)
