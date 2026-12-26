"""Pharmacy-to-pharmacy B2B marketplace listings and inquiries."""

import uuid
from datetime import date, datetime
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.growth import MAX_MARKETPLACE_PRICE_IRR, MAX_MARKETPLACE_QUANTITY

if TYPE_CHECKING:
    from app.models.pharmacy import Pharmacy
    from app.models.user import User


class ListingStatus(StrEnum):
    ACTIVE = "active"
    CLOSED = "closed"


class InquiryStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    WITHDRAWN = "withdrawn"


class MarketplaceListing(Base):
    """A self-reported surplus stock offer published by one pharmacy.

    Listings are intentionally visible across pharmacies while active. They
    never include private stock, prices, or product records.
    """

    __tablename__ = "marketplace_listings"
    __table_args__ = (
        CheckConstraint(
            f"quantity > 0 AND quantity <= {MAX_MARKETPLACE_QUANTITY}",
            name="ck_marketplace_listings_quantity_range",
        ),
        CheckConstraint(
            f"unit_price_irr >= 0 AND unit_price_irr <= {MAX_MARKETPLACE_PRICE_IRR}",
            name="ck_marketplace_listings_price_range",
        ),
        Index("ix_marketplace_listings_status_created_at", "status", "created_at"),
        Index(
            "ix_marketplace_listings_seller_pharmacy_id_status",
            "seller_pharmacy_id",
            "status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    seller_pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    generic_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False, default="عدد")
    # Self-reported asking price in IRR; never treated as verified market pricing.
    unit_price_irr: Mapped[int] = mapped_column(BigInteger, nullable=False)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[ListingStatus] = mapped_column(
        SAEnum(
            ListingStatus,
            name="marketplace_listing_status",
            native_enum=False,
            length=20,
            create_constraint=True,
            validate_strings=True,
            values_callable=lambda enum_class: [member.value for member in enum_class],
        ),
        nullable=False,
        default=ListingStatus.ACTIVE,
        server_default=ListingStatus.ACTIVE.value,
    )
    # When the seller last stated the asking price (kept separately from status changes).
    price_recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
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

    seller_pharmacy: Mapped["Pharmacy"] = relationship()
    created_by: Mapped["User"] = relationship()
    inquiries: Mapped[list["MarketplaceInquiry"]] = relationship(back_populates="listing")


class MarketplaceInquiry(Base):
    """A buyer pharmacy's contact request for one active marketplace listing."""

    __tablename__ = "marketplace_inquiries"
    __table_args__ = (
        CheckConstraint(
            f"quantity > 0 AND quantity <= {MAX_MARKETPLACE_QUANTITY}",
            name="ck_marketplace_inquiries_quantity_range",
        ),
        Index(
            "ix_marketplace_inquiries_listing_id_status",
            "listing_id",
            "status",
        ),
        Index(
            "ix_marketplace_inquiries_buyer_pharmacy_id_status",
            "buyer_pharmacy_id",
            "status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    listing_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("marketplace_listings.id", ondelete="RESTRICT"),
        nullable=False,
    )
    buyer_pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    status: Mapped[InquiryStatus] = mapped_column(
        SAEnum(
            InquiryStatus,
            name="marketplace_inquiry_status",
            native_enum=False,
            length=20,
            create_constraint=True,
            validate_strings=True,
            values_callable=lambda enum_class: [member.value for member in enum_class],
        ),
        nullable=False,
        default=InquiryStatus.PENDING,
        server_default=InquiryStatus.PENDING.value,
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

    listing: Mapped["MarketplaceListing"] = relationship(back_populates="inquiries")
    buyer_pharmacy: Mapped["Pharmacy"] = relationship()
    created_by: Mapped["User"] = relationship()
