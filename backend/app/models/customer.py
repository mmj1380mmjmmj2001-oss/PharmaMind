"""Pharmacy-owned loyalty customers and their append-only points ledger."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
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
from app.core.growth import MAX_LOYALTY_POINTS

if TYPE_CHECKING:
    from app.models.pharmacy import Pharmacy
    from app.models.user import User


class LoyaltyTransactionType(StrEnum):
    """The only ways a customer's points balance may change."""

    EARN = "earn"
    REDEEM = "redeem"
    ADJUSTMENT = "adjustment"


class Customer(Base):
    """A customer enrolled in one pharmacy's loyalty club."""

    __tablename__ = "customers"
    __table_args__ = (
        UniqueConstraint(
            "pharmacy_id",
            "mobile_number",
            name="uq_customers_pharmacy_mobile",
        ),
        CheckConstraint(
            f"loyalty_points >= 0 AND loyalty_points <= {MAX_LOYALTY_POINTS}",
            name="ck_customers_loyalty_points_range",
        ),
        Index("ix_customers_pharmacy_id_is_archived", "pharmacy_id", "is_archived"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )

    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    # Canonical Iranian mobile format: 09xxxxxxxxx. Same person may join two pharmacies.
    mobile_number: Mapped[str] = mapped_column(String(11), nullable=False)
    notes: Mapped[str | None] = mapped_column(String(500), nullable=True)
    loyalty_points: Mapped[int] = mapped_column(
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

    pharmacy: Mapped["Pharmacy"] = relationship()
    transactions: Mapped[list["LoyaltyTransaction"]] = relationship(
        back_populates="customer",
    )


class LoyaltyTransaction(Base):
    """One immutable loyalty points change for a customer."""

    __tablename__ = "loyalty_transactions"
    __table_args__ = (
        CheckConstraint(
            f"points_delta >= -{MAX_LOYALTY_POINTS} AND points_delta <= {MAX_LOYALTY_POINTS}",
            name="ck_loyalty_transactions_delta_range",
        ),
        CheckConstraint(
            f"points_after >= 0 AND points_after <= {MAX_LOYALTY_POINTS}",
            name="ck_loyalty_transactions_after_range",
        ),
        CheckConstraint(
            "(transaction_type = 'earn' AND points_delta > 0) "
            "OR (transaction_type = 'redeem' AND points_delta < 0) "
            "OR (transaction_type = 'adjustment' AND points_delta <> 0)",
            name="ck_loyalty_transactions_type_delta",
        ),
        Index(
            "ix_loyalty_transactions_pharmacy_id_created_at",
            "pharmacy_id",
            "created_at",
        ),
        Index(
            "ix_loyalty_transactions_pharmacy_id_customer_id",
            "pharmacy_id",
            "customer_id",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    pharmacy_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=False,
    )
    customer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    performed_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    transaction_type: Mapped[LoyaltyTransactionType] = mapped_column(
        SAEnum(
            LoyaltyTransactionType,
            name="loyalty_transaction_type",
            native_enum=False,
            length=20,
            create_constraint=True,
            validate_strings=True,
            values_callable=lambda enum_class: [member.value for member in enum_class],
        ),
        nullable=False,
    )
    points_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    points_after: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str] = mapped_column(String(300), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    customer: Mapped["Customer"] = relationship(back_populates="transactions")
    performed_by: Mapped["User"] = relationship()
