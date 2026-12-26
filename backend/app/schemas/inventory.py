"""Request and response schemas for inventory batches and stock movements."""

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

from app.core.inventory import NEAR_EXPIRY_DAYS, MAX_STOCK_QUANTITY
from app.core.text import normalize_digits
from app.models import MovementType, UserRole

BatchFilter = Literal["in_stock", "expiring_soon", "expired", "all"]
ExpiryStatus = Literal["valid", "expiring_soon", "expired"]

OptionalNote = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
RequiredReason = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)
]
BatchNumber = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
StockQuantity = Annotated[int, Field(ge=1, le=MAX_STOCK_QUANTITY)]
CountedQuantity = Annotated[int, Field(ge=0, le=MAX_STOCK_QUANTITY)]
AdjustmentDelta = Annotated[
    int, Field(ge=-MAX_STOCK_QUANTITY, le=MAX_STOCK_QUANTITY)
]


def _blank_to_none(value: str | None) -> str | None:
    return value or None


class ReceiptRequest(BaseModel):
    """Receive stock into a new or existing batch."""

    product_id: UUID
    batch_number: BatchNumber
    expiry_date: date
    quantity: StockQuantity
    note: OptionalNote | None = None

    @field_validator("batch_number")
    @classmethod
    def normalize_batch_number(cls, value: str) -> str:
        return normalize_digits(value)

    @field_validator("note")
    @classmethod
    def blank_note_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)


class CountRequest(BaseModel):
    """Record a physical count and set the batch to the counted quantity."""

    counted_quantity: CountedQuantity
    note: OptionalNote | None = None

    @field_validator("note")
    @classmethod
    def blank_note_to_none(cls, value: str | None) -> str | None:
        return _blank_to_none(value)


class AdjustmentRequest(BaseModel):
    """Increase or decrease a batch with a mandatory reason."""

    quantity_delta: AdjustmentDelta
    note: RequiredReason

    @model_validator(mode="after")
    def reject_zero_delta(self) -> "AdjustmentRequest":
        if self.quantity_delta == 0:
            raise ValueError("مقدار اصلاح نمی‌تواند صفر باشد.")
        return self


class InventoryBatchOut(BaseModel):
    """Safe representation of a batch, including its expiry state."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    product_id: UUID
    product_name: str
    product_generic_name: str | None
    product_unit: str
    product_is_archived: bool
    batch_number: str
    expiry_date: date
    quantity_on_hand: int
    expiry_status: ExpiryStatus
    days_until_expiry: int
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def serialize_timestamps(self, value: datetime) -> datetime:
        """Always expose timestamps in UTC, regardless of database timezone."""

        return value.astimezone(UTC)


class StockMovementOut(BaseModel):
    """Safe representation of one append-only stock history entry."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    product_id: UUID
    product_name: str
    product_unit: str
    batch_id: UUID
    batch_number: str
    expiry_date: date
    movement_type: MovementType
    quantity_delta: int
    quantity_after: int
    note: str | None
    performed_by_name: str
    performed_by_role: UserRole
    created_at: datetime

    @field_serializer("created_at")
    def serialize_created_at(self, value: datetime) -> datetime:
        return value.astimezone(UTC)


class InventoryOperationOut(BaseModel):
    """The updated batch and the movement created by a stock operation."""

    batch: InventoryBatchOut
    movement: StockMovementOut


class InventorySummaryOut(BaseModel):
    """Aggregated inventory facts used by the dashboard."""

    in_stock_batches: int
    near_expiry_batches: int
    expired_batches: int
    inventory_value_irr: int
    unpriced_batches: int
    low_stock_products: int
    near_expiry_days: int = NEAR_EXPIRY_DAYS
