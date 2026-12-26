"""Pharmacy-owned products for the medicine catalog."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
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

if TYPE_CHECKING:
    from app.models.pharmacy import Pharmacy


class Product(Base):
    """A catalog item owned by exactly one pharmacy.

    Products are never hard-deleted when they have history. Instead they are
    archived so future stock and report records remain linked and auditable.
    """

    __tablename__ = "products"
    __table_args__ = (
        UniqueConstraint("pharmacy_id", "barcode", name="uq_products_pharmacy_barcode"),
        CheckConstraint(
            "reorder_point >= 0",
            name="ck_products_reorder_point_nonnegative",
        ),
        CheckConstraint(
            "purchase_price_irr IS NULL OR purchase_price_irr >= 0",
            name="ck_products_purchase_price_nonnegative",
        ),
        CheckConstraint(
            "selling_price_irr IS NULL OR selling_price_irr >= 0",
            name="ck_products_selling_price_nonnegative",
        ),
        Index("ix_products_pharmacy_id_is_archived", "pharmacy_id", "is_archived"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    generic_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Digits only (4..64). Unique per pharmacy when present; NULL is allowed.
    barcode: Mapped[str | None] = mapped_column(String(64), nullable=True)
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    company: Mapped[str | None] = mapped_column(String(150), nullable=True)
    packaging: Mapped[str | None] = mapped_column(String(100), nullable=True)
    unit: Mapped[str] = mapped_column(String(30), nullable=False, default="عدد")
    shelf_location: Mapped[str | None] = mapped_column(String(100), nullable=True)

    # All money is stored as whole Iranian rials (IRR), never floating point.
    purchase_price_irr: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    selling_price_irr: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    reorder_point: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )
    is_archived: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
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

    pharmacy: Mapped["Pharmacy"] = relationship(back_populates="products")
