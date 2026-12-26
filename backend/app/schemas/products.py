"""Request and response schemas for the pharmacy product catalog."""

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

from app.core.text import normalize_barcode

ProductStatus = Literal["active", "archived", "all"]

_MAX_PRICE_IRR = 10**15
_MAX_REORDER_POINT = 1_000_000

OptionalName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
OptionalShortText = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=150)
]
OptionalSmallText = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=100)
]
PriceField = Annotated[int, Field(ge=0, le=_MAX_PRICE_IRR)]
ReorderPointField = Annotated[int, Field(ge=0, le=_MAX_REORDER_POINT)]


def _blank_to_none(value: str | None) -> str | None:
    return value or None


def _optional_barcode(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    return normalize_barcode(value)


class ProductCreateRequest(BaseModel):
    """Create a catalog product inside the signed-in user's pharmacy."""

    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=200)
    ]
    generic_name: OptionalName | None = None
    barcode: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=80)
    ] | None = None
    category: OptionalSmallText | None = None
    company: OptionalShortText | None = None
    packaging: OptionalSmallText | None = None
    unit: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)
    ] = "عدد"
    shelf_location: OptionalSmallText | None = None
    purchase_price_irr: PriceField | None = None
    selling_price_irr: PriceField | None = None
    reorder_point: ReorderPointField = 0

    @field_validator("generic_name", "category", "company", "packaging", "shelf_location")
    @classmethod
    def optional_text_blank_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @field_validator("barcode")
    @classmethod
    def valid_barcode(cls, value: str | None) -> str | None:
        return _optional_barcode(value)


class ProductUpdateRequest(BaseModel):
    """Partially edit a product or archive/restore it.

    Only fields explicitly present in the request are changed. Sending `null`
    clears optional fields such as prices, barcode, company, and shelf location.
    """

    name: (
        Annotated[
            str,
            StringConstraints(strip_whitespace=True, min_length=2, max_length=200),
        ]
        | None
    ) = None
    generic_name: OptionalName | None = None
    barcode: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=80)
    ] | None = None
    category: OptionalSmallText | None = None
    company: OptionalShortText | None = None
    packaging: OptionalSmallText | None = None
    unit: (
        Annotated[
            str,
            StringConstraints(strip_whitespace=True, min_length=1, max_length=30),
        ]
        | None
    ) = None
    shelf_location: OptionalSmallText | None = None
    purchase_price_irr: PriceField | None = None
    selling_price_irr: PriceField | None = None
    reorder_point: ReorderPointField | None = None
    is_archived: bool | None = None

    @field_validator("generic_name", "category", "company", "packaging", "shelf_location")
    @classmethod
    def optional_text_blank_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @field_validator("barcode")
    @classmethod
    def valid_barcode(cls, value: str | None) -> str | None:
        return _optional_barcode(value)

    @model_validator(mode="after")
    def validate_explicit_changes(self) -> "ProductUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("حداقل یک مورد برای ویرایش مشخص کنید.")

        for field_name in ("name", "unit", "reorder_point", "is_archived"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError("مقدار این فیلد نمی‌تواند خالی باشد.")

        return self


class ProductOut(BaseModel):
    """Safe representation of a product. Never exposes tenant-control fields."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    generic_name: str | None
    barcode: str | None
    category: str | None
    company: str | None
    packaging: str | None
    unit: str
    shelf_location: str | None
    purchase_price_irr: int | None
    selling_price_irr: int | None
    reorder_point: int
    is_archived: bool
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def serialize_timestamps(self, value: datetime) -> datetime:
        """Always expose catalog timestamps in UTC, regardless of database timezone."""

        return value.astimezone(UTC)
