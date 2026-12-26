"""Pharmacy-owned stock batches and append-only stock movements."""

import uuid
from datetime import date, datetime
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.inventory import MAX_STOCK_QUANTITY

if TYPE_CHECKING:
    from app.models.product import Product
    from app.models.user import User


class MovementType(StrEnum):
    """The only ways stock quantity may change in M4."""

    RECEIPT = "receipt"
    COUNT = "count"
    ADJUSTMENT = "adjustment"


class InventoryBatch(Base):
    """A medicine batch held by one pharmacy.

    A batch is identified by its product, batch number, and expiry date.
    Receiving the same product and batch number with the same expiry adds to
    the existing batch; a different expiry is rejected so one batch number
    cannot silently point at two dates.
    """

    __tablename__ = "inventory_batches"
    __table_args__ = (
        UniqueConstraint(
            "pharmacy_id",
            "product_id",
            "batch_number",
            name="uq_inventory_batches_pharmacy_product_batch",
        ),
        CheckConstraint(
            f"quantity_on_hand >= 0 AND quantity_on_hand <= {MAX_STOCK_QUANTITY}",
            name="ck_inventory_batches_quantity_range",
        ),
        Index(
            "ix_inventory_batches_pharmacy_id_product_id",
            "pharmacy_id",
            "product_id",
        ),
        Index(
            "ix_inventory_batches_pharmacy_id_expiry_date",
            "pharmacy_id",
            "expiry_date",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=False,
    )

    batch_number: Mapped[str] = mapped_column(String(100), nullable=False)
    # Calendar date, not a timestamp: expiry is independent of time zones.
    expiry_date: Mapped[date] = mapped_column(Date, nullable=False)
    quantity_on_hand: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    product: Mapped["Product"] = relationship()


class StockMovement(Base):
    """One immutable entry in a pharmacy's stock history.

    Movements are never updated or deleted by the application. Every receipt,
    count, and adjustment appends a row with the resulting quantity and the
    user who performed it.
    """

    __tablename__ = "stock_movements"
    __table_args__ = (
        CheckConstraint(
            f"quantity_delta >= -{MAX_STOCK_QUANTITY} AND quantity_delta <= {MAX_STOCK_QUANTITY}",
            name="ck_stock_movements_delta_range",
        ),
        CheckConstraint(
            f"quantity_after >= 0 AND quantity_after <= {MAX_STOCK_QUANTITY}",
            name="ck_stock_movements_after_range",
        ),
        CheckConstraint(
            "(movement_type = 'receipt' AND quantity_delta > 0) "
            "OR (movement_type = 'count') "
            "OR (movement_type = 'adjustment' AND quantity_delta <> 0)",
            name="ck_stock_movements_type_quantity",
        ),
        Index(
            "ix_stock_movements_pharmacy_id_created_at",
            "pharmacy_id",
            "created_at",
        ),
        Index(
            "ix_stock_movements_pharmacy_id_product_id",
            "pharmacy_id",
            "product_id",
        ),
        Index(
            "ix_stock_movements_pharmacy_id_batch_id",
            "pharmacy_id",
            "batch_id",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=False,
    )
    batch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("inventory_batches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    performed_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    movement_type: Mapped[MovementType] = mapped_column(
        SAEnum(
            MovementType,
            name="stock_movement_type",
            native_enum=False,
            length=20,
            create_constraint=True,
            validate_strings=True,
            values_callable=lambda enum_class: [member.value for member in enum_class],
        ),
        nullable=False,
    )
    quantity_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity_after: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    product: Mapped["Product"] = relationship()
    batch: Mapped["InventoryBatch"] = relationship()
    performed_by: Mapped["User"] = relationship()
