"""User accounts and roles."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, CheckConstraint, DateTime, Enum as SAEnum, ForeignKey, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.pharmacy import Pharmacy
    from app.models.user_session import UserSession


class UserRole(StrEnum):
    """Roles defined by the product blueprint.

    The MVP activates super_admin, owner, manager, and employee. The company
    representative and distributor roles are reserved for the marketplace phase.
    """

    SUPER_ADMIN = "super_admin"
    OWNER = "owner"
    MANAGER = "manager"
    EMPLOYEE = "employee"
    COMPANY_REPRESENTATIVE = "company_representative"
    DISTRIBUTOR = "distributor"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "(role = 'super_admin' AND pharmacy_id IS NULL) "
            "OR (role <> 'super_admin' AND pharmacy_id IS NOT NULL)",
            name="ck_users_pharmacy_matches_role",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)

    # NULL only for a platform super admin. Pharmacy users always belong to one pharmacy.
    pharmacy_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("pharmacies.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    full_name: Mapped[str] = mapped_column(String(150), nullable=False)

    # Canonical Iranian mobile format: 09xxxxxxxxx. Unique for one-user-one-pharmacy MVP.
    mobile_number: Mapped[str] = mapped_column(String(11), nullable=False, unique=True, index=True)

    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)

    role: Mapped[UserRole] = mapped_column(
        SAEnum(
            UserRole,
            name="user_role",
            native_enum=False,
            length=32,
            create_constraint=True,
            validate_strings=True,
            values_callable=lambda enum_class: [member.value for member in enum_class],
        ),
        nullable=False,
        default=UserRole.EMPLOYEE,
        server_default=UserRole.EMPLOYEE.value,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
    )

    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    pharmacy: Mapped["Pharmacy | None"] = relationship(
        back_populates="users",
        lazy="joined",
    )
    sessions: Mapped[list["UserSession"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
