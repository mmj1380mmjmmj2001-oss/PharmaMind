"""Business rules for the pharmacy-owned product catalog.

Every query filters by the `pharmacy_id` supplied by the authenticated session.
No function accepts a target pharmacy from request input, so one pharmacy can
never list, edit, archive, or restore another pharmacy's products.
"""

from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.text import normalize_digits
from app.models import Product
from app.schemas.products import (
    ProductCreateRequest,
    ProductStatus,
    ProductUpdateRequest,
)


class ProductServiceError(Exception):
    """Base class for expected product-catalog failures."""


class ProductNotFoundError(ProductServiceError):
    """Raised when the product does not exist in the signed-in pharmacy."""


class DuplicateBarcodeError(ProductServiceError):
    """Raised when the barcode is already used by another product in the pharmacy."""


def _escape_like(value: str) -> str:
    """Escape LIKE wildcards so user input is always treated as plain text."""

    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def list_products(
    db: Session,
    pharmacy_id: UUID,
    *,
    search: str | None = None,
    status: ProductStatus = "active",
) -> list[Product]:
    """Return products in one pharmacy, optionally filtered by search and status."""

    statement = select(Product).where(Product.pharmacy_id == pharmacy_id)

    if status == "active":
        statement = statement.where(Product.is_archived.is_(False))
    elif status == "archived":
        statement = statement.where(Product.is_archived.is_(True))

    raw_search = (search or "").strip()
    if raw_search:
        # Include both the original text and a Latin-digit version so Persian
        # digit input finds barcodes and Latin digits in names.
        variants = {raw_search, normalize_digits(raw_search)}
        conditions = []
        for variant in variants:
            pattern = f"%{_escape_like(variant)}%"
            for column in (
                Product.name,
                Product.generic_name,
                Product.barcode,
                Product.category,
                Product.company,
                Product.packaging,
                Product.unit,
                Product.shelf_location,
            ):
                conditions.append(column.ilike(pattern, escape="\\"))
        statement = statement.where(or_(*conditions))

    statement = statement.order_by(Product.name.asc(), Product.created_at.asc())
    return list(db.scalars(statement).all())


def create_product(
    db: Session,
    pharmacy_id: UUID,
    data: ProductCreateRequest,
) -> Product:
    """Create an active product in the authenticated user's pharmacy."""

    if data.barcode is not None:
        existing_id = db.scalar(
            select(Product.id).where(
                Product.pharmacy_id == pharmacy_id,
                Product.barcode == data.barcode,
            )
        )
        if existing_id is not None:
            raise DuplicateBarcodeError

    product = Product(
        pharmacy_id=pharmacy_id,
        **data.model_dump(),
        is_archived=False,
    )
    db.add(product)

    try:
        db.commit()
    except IntegrityError as exc:
        # Handles two simultaneous creations using the same barcode.
        db.rollback()
        raise DuplicateBarcodeError from exc

    db.refresh(product)
    return product


def update_product(
    db: Session,
    pharmacy_id: UUID,
    product_id: UUID,
    data: ProductUpdateRequest,
) -> Product:
    """Edit a product or archive/restore it inside the authenticated pharmacy."""

    product = db.scalar(
        select(Product).where(
            Product.id == product_id,
            Product.pharmacy_id == pharmacy_id,
        )
    )
    if product is None:
        raise ProductNotFoundError

    changes = data.model_dump(include=set(data.model_fields_set))
    for field_name, value in changes.items():
        setattr(product, field_name, value)

    try:
        db.commit()
    except IntegrityError as exc:
        # A database constraint is the final guard for duplicate barcodes.
        db.rollback()
        raise DuplicateBarcodeError from exc

    db.refresh(product)
    return product
