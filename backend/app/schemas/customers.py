"""Request and response schemas for loyalty customers and their points ledger."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_serializer,
    field_validator,
    model_validator,
)

from app.core.growth import MAX_LOYALTY_POINTS
from app.core.phone import normalize_iranian_mobile
from app.models import LoyaltyTransactionType, UserRole

CustomerStatus = Literal["active", "archived", "all"]

FullNameField = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)
]
OptionalNotes = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
MobileField = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)]
NoteField = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=300)]
PointsDelta = Annotated[
    int, Field(ge=-MAX_LOYALTY_POINTS, le=MAX_LOYALTY_POINTS)
]


def _blank_to_none(value: str | None) -> str | None:
    return value or None


def _canonical_mobile(value: str) -> str:
    return normalize_iranian_mobile(value)


class CustomerCreateRequest(BaseModel):
    """Enroll a customer in the signed-in pharmacy's loyalty club."""

    full_name: FullNameField
    mobile_number: MobileField
    notes: OptionalNotes | None = None

    @field_validator("mobile_number")
    @classmethod
    def valid_mobile(cls, value: str) -> str:
        return _canonical_mobile(value)

    @field_validator("notes")
    @classmethod
    def blank_notes_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)


class CustomerUpdateRequest(BaseModel):
    """Partially edit, archive, or restore a loyalty customer."""

    full_name: FullNameField | None = None
    mobile_number: MobileField | None = None
    notes: OptionalNotes | None = None
    is_archived: bool | None = None

    @field_validator("mobile_number")
    @classmethod
    def valid_mobile(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _canonical_mobile(value)

    @field_validator("notes")
    @classmethod
    def blank_notes_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @model_validator(mode="after")
    def validate_explicit_changes(self) -> "CustomerUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("حداقل یک مورد برای ویرایش مشخص کنید.")
        for field_name in ("full_name", "mobile_number", "is_archived"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError("مقدار این فیلد نمی‌تواند خالی باشد.")
        return self


class LoyaltyTransactionCreateRequest(BaseModel):
    """Append one audited loyalty points change with a mandatory reason."""

    transaction_type: LoyaltyTransactionType
    points_delta: PointsDelta
    note: NoteField

    @model_validator(mode="after")
    def validate_sign(self) -> "LoyaltyTransactionCreateRequest":
        if self.transaction_type == LoyaltyTransactionType.EARN and self.points_delta <= 0:
            raise ValueError("برای ثبت امتیاز، مقدار باید مثبت باشد.")
        if self.transaction_type == LoyaltyTransactionType.REDEEM and self.points_delta >= 0:
            raise ValueError("برای استفاده از امتیاز، مقدار باید منفی باشد.")
        if self.transaction_type == LoyaltyTransactionType.ADJUSTMENT and self.points_delta == 0:
            raise ValueError("مقدار اصلاح نمی‌تواند صفر باشد.")
        return self


class CustomerOut(BaseModel):
    """Safe loyalty customer representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    full_name: str
    mobile_number: str
    notes: str | None
    loyalty_points: int
    is_archived: bool
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def serialize_timestamps(self, value: datetime) -> datetime:
        return value.astimezone(UTC)


class LoyaltyTransactionOut(BaseModel):
    """Safe representation of one append-only loyalty ledger entry."""

    id: UUID
    customer_id: UUID
    transaction_type: LoyaltyTransactionType
    points_delta: int
    points_after: int
    note: str
    performed_by_name: str
    performed_by_role: UserRole
    created_at: datetime

    @field_serializer("created_at")
    def serialize_created_at(self, value: datetime) -> datetime:
        return value.astimezone(UTC)


class CustomerLoyaltyOperationOut(BaseModel):
    """The updated customer balance and the ledger entry that changed it."""

    customer: CustomerOut
    transaction: LoyaltyTransactionOut
