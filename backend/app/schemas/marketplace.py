"""Request and response schemas for the pharmacy-to-pharmacy marketplace."""

from datetime import UTC, date, datetime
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

from app.core.growth import MAX_MARKETPLACE_PRICE_IRR, MAX_MARKETPLACE_QUANTITY
from app.models import InquiryStatus, ListingStatus

ListingStatusFilter = Literal["active", "closed", "all"]
InquiryScope = Literal["received", "sent"]
InquiryTargetStatus = Literal["accepted", "declined", "withdrawn"]

TitleField = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=200)
]
OptionalGeneric = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
OptionalCategory = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
OptionalDescription = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=500)
]
UnitField = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]
QuantityField = Annotated[int, Field(ge=1, le=MAX_MARKETPLACE_QUANTITY)]
PriceField = Annotated[int, Field(ge=0, le=MAX_MARKETPLACE_PRICE_IRR)]
InquiryMessage = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)
]


def _blank_to_none(value: str | None) -> str | None:
    return value or None


class ListingCreateRequest(BaseModel):
    """Publish a self-reported surplus stock listing for other pharmacies."""

    title: TitleField
    generic_name: OptionalGeneric | None = None
    category: OptionalCategory | None = None
    description: OptionalDescription | None = None
    quantity: QuantityField
    unit: UnitField = "عدد"
    unit_price_irr: PriceField
    expiry_date: date | None = None

    @field_validator("generic_name", "category", "description")
    @classmethod
    def optional_text_blank_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)


class ListingUpdateRequest(BaseModel):
    """Edit, close, or reopen one of the signed-in pharmacy's listings."""

    title: TitleField | None = None
    generic_name: OptionalGeneric | None = None
    category: OptionalCategory | None = None
    description: OptionalDescription | None = None
    quantity: QuantityField | None = None
    unit: UnitField | None = None
    unit_price_irr: PriceField | None = None
    expiry_date: date | None = None
    status: ListingStatus | None = None

    @field_validator("generic_name", "category", "description")
    @classmethod
    def optional_text_blank_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @model_validator(mode="after")
    def validate_explicit_changes(self) -> "ListingUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("حداقل یک مورد برای ویرایش مشخص کنید.")
        for field_name in ("title", "quantity", "unit", "unit_price_irr", "status"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError("مقدار این فیلد نمی‌تواند خالی باشد.")
        return self


class InquiryCreateRequest(BaseModel):
    """Send a purchase inquiry for an active listing."""

    quantity: QuantityField
    message: InquiryMessage


class InquiryUpdateRequest(BaseModel):
    """Seller accepts/declines or buyer withdraws a pending inquiry."""

    status: InquiryTargetStatus


class MarketplaceListingOut(BaseModel):
    """Public listing shape. Prices are explicitly seller-reported and unverified."""

    id: UUID
    title: str
    generic_name: str | None
    category: str | None
    description: str | None
    quantity: int
    unit: str
    unit_price_irr: int
    expiry_date: date | None
    status: ListingStatus
    seller_pharmacy_name: str
    is_own: bool
    price_source: Literal["seller_reported"] = "seller_reported"
    price_recorded_at: datetime
    created_at: datetime
    updated_at: datetime

    @field_serializer("price_recorded_at", "created_at", "updated_at")
    def serialize_timestamps(self, value: datetime) -> datetime:
        return value.astimezone(UTC)


class MarketplaceInquiryOut(BaseModel):
    """Inquiry shape scoped to the buyer or seller pharmacy."""

    id: UUID
    listing_id: UUID
    listing_title: str
    listing_unit: str
    listing_unit_price_irr: int
    listing_status: ListingStatus
    quantity: int
    message: str
    status: InquiryStatus
    seller_pharmacy_name: str
    buyer_pharmacy_name: str
    created_by_name: str
    direction: InquiryScope
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def serialize_timestamps(self, value: datetime) -> datetime:
        return value.astimezone(UTC)
