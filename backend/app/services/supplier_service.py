"""Business rules for pharmacy-owned supplier records.

Every query filters by the pharmacy_id supplied by the authenticated session.
Suppliers are archived, never deleted by the application.
"""

from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.text import normalize_digits
from app.models import Supplier
from app.schemas.suppliers import (
    SupplierCreateRequest,
    SupplierStatus,
    SupplierUpdateRequest,
)


class SupplierServiceError(Exception):
    """Base class for expected supplier failures."""


class SupplierNotFoundError(SupplierServiceError):
    """The supplier does not exist in the signed-in pharmacy."""


class DuplicateSupplierNameError(SupplierServiceError):
    """Another supplier in the pharmacy already uses this name."""


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _name_in_use(
    db: Session,
    pharmacy_id: UUID,
    name: str,
    *,
    exclude_id: UUID | None = None,
) -> bool:
    statement = select(Supplier.id).where(
        Supplier.pharmacy_id == pharmacy_id,
        Supplier.name == name,
    )
    if exclude_id is not None:
        statement = statement.where(Supplier.id != exclude_id)
    return db.scalar(statement) is not None


def list_suppliers(
    db: Session,
    pharmacy_id: UUID,
    *,
    search: str | None = None,
    status: SupplierStatus = "active",
) -> list[Supplier]:
    """Return suppliers for one pharmacy filtered by search text and status."""

    statement = select(Supplier).where(Supplier.pharmacy_id == pharmacy_id)
    if status == "active":
        statement = statement.where(Supplier.is_archived.is_(False))
    elif status == "archived":
        statement = statement.where(Supplier.is_archived.is_(True))

    raw_search = (search or "").strip()
    if raw_search:
        variants = {raw_search, normalize_digits(raw_search)}
        conditions = []
        for variant in variants:
            pattern = f"%{_escape_like(variant)}%"
            for column in (
                Supplier.name,
                Supplier.contact_name,
                Supplier.phone,
                Supplier.email,
                Supplier.address,
                Supplier.notes,
            ):
                conditions.append(column.ilike(pattern, escape="\\"))
        statement = statement.where(or_(*conditions))

    statement = statement.order_by(Supplier.name.asc(), Supplier.id.asc())
    return list(db.scalars(statement).all())


def create_supplier(
    db: Session,
    pharmacy_id: UUID,
    data: SupplierCreateRequest,
) -> Supplier:
    """Create an active supplier inside the signed-in pharmacy."""

    if _name_in_use(db, pharmacy_id, data.name):
        raise DuplicateSupplierNameError

    supplier = Supplier(pharmacy_id=pharmacy_id, **data.model_dump(), is_archived=False)
    db.add(supplier)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateSupplierNameError from exc
    db.refresh(supplier)
    return supplier


def update_supplier(
    db: Session,
    pharmacy_id: UUID,
    supplier_id: UUID,
    data: SupplierUpdateRequest,
) -> Supplier:
    """Edit, archive, or restore a supplier inside the signed-in pharmacy."""

    supplier = db.scalar(
        select(Supplier).where(
            Supplier.id == supplier_id,
            Supplier.pharmacy_id == pharmacy_id,
        )
    )
    if supplier is None:
        raise SupplierNotFoundError

    changes = data.model_dump(include=set(data.model_fields_set))
    if "name" in changes and _name_in_use(
        db, pharmacy_id, changes["name"], exclude_id=supplier_id
    ):
        raise DuplicateSupplierNameError

    for field_name, value in changes.items():
        setattr(supplier, field_name, value)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateSupplierNameError from exc
    db.refresh(supplier)
    return supplier
