"""Business rules for stock batches, expiry dates, and stock history.

Every query filters by the `pharmacy_id` supplied by the authenticated session.
Stock changes always happen in one transaction with an appended movement row;
movements are never edited or deleted by the application.
"""

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, contains_eager, joinedload

from app.core.inventory import MAX_STOCK_QUANTITY, NEAR_EXPIRY_DAYS
from app.core.text import normalize_digits
from app.models import InventoryBatch, MovementType, Product, StockMovement
from app.schemas.inventory import (
    AdjustmentRequest,
    BatchFilter,
    CountRequest,
    InventoryBatchOut,
    InventoryOperationOut,
    InventorySummaryOut,
    ReceiptRequest,
    StockMovementOut,
)

TEHRAN_TZ = ZoneInfo("Asia/Tehran")


class InventoryServiceError(Exception):
    """Base class for expected inventory failures."""


class ProductNotFoundError(InventoryServiceError):
    """The product does not exist in the signed-in pharmacy."""


class BatchNotFoundError(InventoryServiceError):
    """The batch does not exist in the signed-in pharmacy."""


class ArchivedProductError(InventoryServiceError):
    """New stock cannot be received for an archived product."""


class ExpiryInPastError(InventoryServiceError):
    """A received batch must not already be expired."""


class DuplicateBatchNumberError(InventoryServiceError):
    """The product already has this batch number with another expiry date."""


class QuantityLimitError(InventoryServiceError):
    """A batch would exceed the maximum supported quantity."""


class InsufficientStockError(InventoryServiceError):
    """An adjustment would make the batch quantity negative."""


class InvalidAdjustmentError(InventoryServiceError):
    """An adjustment must change the quantity."""


def today_in_tehran() -> date:
    """Return today's calendar date in Iran for expiry comparisons."""

    return datetime.now(TEHRAN_TZ).date()


def expiry_status(expiry_date: date, today: date) -> str:
    """Classify a batch expiry date relative to today in Tehran."""

    days_left = (expiry_date - today).days
    if days_left < 0:
        return "expired"
    if days_left <= NEAR_EXPIRY_DAYS:
        return "expiring_soon"
    return "valid"


def _escape_like(value: str) -> str:
    """Escape LIKE wildcards so user input is always treated as plain text."""

    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def batch_out(batch: InventoryBatch, today: date | None = None) -> InventoryBatchOut:
    """Convert an ORM batch (with its product loaded) into a safe response."""

    current_day = today or today_in_tehran()
    product = batch.product
    return InventoryBatchOut(
        id=batch.id,
        product_id=batch.product_id,
        product_name=product.name,
        product_generic_name=product.generic_name,
        product_unit=product.unit,
        product_is_archived=product.is_archived,
        batch_number=batch.batch_number,
        expiry_date=batch.expiry_date,
        quantity_on_hand=batch.quantity_on_hand,
        expiry_status=expiry_status(batch.expiry_date, current_day),
        days_until_expiry=(batch.expiry_date - current_day).days,
        created_at=batch.created_at,
        updated_at=batch.updated_at,
    )


def movement_out(movement: StockMovement) -> StockMovementOut:
    """Convert an ORM movement (with product/batch/user loaded) safely."""

    return StockMovementOut(
        id=movement.id,
        product_id=movement.product_id,
        product_name=movement.product.name,
        product_unit=movement.product.unit,
        batch_id=movement.batch_id,
        batch_number=movement.batch.batch_number,
        expiry_date=movement.batch.expiry_date,
        movement_type=movement.movement_type,
        quantity_delta=movement.quantity_delta,
        quantity_after=movement.quantity_after,
        note=movement.note,
        performed_by_name=movement.performed_by.full_name,
        performed_by_role=movement.performed_by.role,
        created_at=movement.created_at,
    )


def operation_out(
    batch: InventoryBatch,
    movement: StockMovement,
    today: date | None = None,
) -> InventoryOperationOut:
    return InventoryOperationOut(
        batch=batch_out(batch, today),
        movement=movement_out(movement),
    )


def _load_batch(
    db: Session,
    pharmacy_id: UUID,
    batch_id: UUID,
) -> InventoryBatch:
    batch = db.scalar(
        select(InventoryBatch)
        .options(joinedload(InventoryBatch.product))
        .where(
            InventoryBatch.id == batch_id,
            InventoryBatch.pharmacy_id == pharmacy_id,
        )
    )
    if batch is None:  # pragma: no cover - a just-committed row must exist
        raise BatchNotFoundError
    return batch


def _load_movement(
    db: Session,
    pharmacy_id: UUID,
    movement_id: UUID,
) -> StockMovement:
    movement = db.scalar(
        select(StockMovement)
        .options(
            joinedload(StockMovement.product),
            joinedload(StockMovement.batch),
            joinedload(StockMovement.performed_by),
        )
        .where(
            StockMovement.id == movement_id,
            StockMovement.pharmacy_id == pharmacy_id,
        )
    )
    if movement is None:  # pragma: no cover - a just-committed row must exist
        raise BatchNotFoundError
    return movement


def list_batches(
    db: Session,
    pharmacy_id: UUID,
    *,
    search: str | None = None,
    status: BatchFilter = "in_stock",
    product_id: UUID | None = None,
) -> list[InventoryBatch]:
    """Return batches in one pharmacy with optional search and expiry filter."""

    today = today_in_tehran()
    near_limit = today + timedelta(days=NEAR_EXPIRY_DAYS)

    statement = (
        select(InventoryBatch)
        .join(InventoryBatch.product)
        .options(contains_eager(InventoryBatch.product))
        .where(InventoryBatch.pharmacy_id == pharmacy_id)
    )

    if product_id is not None:
        statement = statement.where(InventoryBatch.product_id == product_id)

    if status == "in_stock":
        statement = statement.where(InventoryBatch.quantity_on_hand > 0)
    elif status == "expiring_soon":
        statement = statement.where(
            InventoryBatch.quantity_on_hand > 0,
            InventoryBatch.expiry_date >= today,
            InventoryBatch.expiry_date <= near_limit,
        )
    elif status == "expired":
        statement = statement.where(
            InventoryBatch.quantity_on_hand > 0,
            InventoryBatch.expiry_date < today,
        )

    raw_search = (search or "").strip()
    if raw_search:
        variants = {raw_search, normalize_digits(raw_search)}
        conditions = []
        for variant in variants:
            pattern = f"%{_escape_like(variant)}%"
            for column in (
                Product.name,
                Product.generic_name,
                Product.barcode,
                Product.shelf_location,
                InventoryBatch.batch_number,
            ):
                conditions.append(column.ilike(pattern, escape="\\"))
        statement = statement.where(or_(*conditions))

    statement = statement.order_by(
        InventoryBatch.expiry_date.asc(),
        Product.name.asc(),
        InventoryBatch.batch_number.asc(),
    )
    return list(db.scalars(statement).all())


def _record_receipt(
    db: Session,
    batch: InventoryBatch,
    *,
    quantity: int,
    note: str | None,
    user_id: UUID,
) -> tuple[InventoryBatch, StockMovement]:
    new_quantity = batch.quantity_on_hand + quantity
    if new_quantity > MAX_STOCK_QUANTITY:
        raise QuantityLimitError

    batch.quantity_on_hand = new_quantity
    # Flush first so a newly-created batch has an ID for the movement row.
    db.flush()
    movement = StockMovement(
        pharmacy_id=batch.pharmacy_id,
        product_id=batch.product_id,
        batch_id=batch.id,
        performed_by_user_id=user_id,
        movement_type=MovementType.RECEIPT,
        quantity_delta=quantity,
        quantity_after=new_quantity,
        note=note,
    )
    db.add(movement)
    db.commit()

    batch_id, movement_id = batch.id, movement.id
    pharmacy_id = batch.pharmacy_id
    return (
        _load_batch(db, pharmacy_id, batch_id),
        _load_movement(db, pharmacy_id, movement_id),
    )


def receive_stock(
    db: Session,
    pharmacy_id: UUID,
    user_id: UUID,
    data: ReceiptRequest,
) -> tuple[InventoryBatch, StockMovement]:
    """Receive stock into a new batch or add to an existing matching batch."""

    if data.expiry_date < today_in_tehran():
        raise ExpiryInPastError

    for attempt in range(2):
        product = db.scalar(
            select(Product).where(
                Product.id == data.product_id,
                Product.pharmacy_id == pharmacy_id,
            )
        )
        if product is None:
            raise ProductNotFoundError
        if product.is_archived:
            raise ArchivedProductError

        batch = db.scalar(
            select(InventoryBatch)
            .where(
                InventoryBatch.pharmacy_id == pharmacy_id,
                InventoryBatch.product_id == data.product_id,
                InventoryBatch.batch_number == data.batch_number,
            )
            .with_for_update()
        )

        if batch is not None:
            if batch.expiry_date != data.expiry_date:
                raise DuplicateBatchNumberError
            return _record_receipt(
                db,
                batch,
                quantity=data.quantity,
                note=data.note,
                user_id=user_id,
            )

        new_batch = InventoryBatch(
            pharmacy_id=pharmacy_id,
            product_id=data.product_id,
            batch_number=data.batch_number,
            expiry_date=data.expiry_date,
            quantity_on_hand=0,
        )
        db.add(new_batch)
        try:
            return _record_receipt(
                db,
                new_batch,
                quantity=data.quantity,
                note=data.note,
                user_id=user_id,
            )
        except IntegrityError:
            # Another request may have created the same batch between our
            # lookup and insert. Retry once against the now-existing batch.
            db.rollback()
            if attempt == 1:
                raise DuplicateBatchNumberError from None

    raise DuplicateBatchNumberError  # pragma: no cover - loop always returns


def _locked_batch(
    db: Session,
    pharmacy_id: UUID,
    batch_id: UUID,
) -> InventoryBatch:
    batch = db.scalar(
        select(InventoryBatch)
        .where(
            InventoryBatch.id == batch_id,
            InventoryBatch.pharmacy_id == pharmacy_id,
        )
        .with_for_update()
    )
    if batch is None:
        raise BatchNotFoundError
    return batch


def count_batch(
    db: Session,
    pharmacy_id: UUID,
    user_id: UUID,
    batch_id: UUID,
    data: CountRequest,
) -> tuple[InventoryBatch, StockMovement]:
    """Set a batch to its physically counted quantity and record the change."""

    if data.counted_quantity > MAX_STOCK_QUANTITY:
        raise QuantityLimitError

    batch = _locked_batch(db, pharmacy_id, batch_id)
    delta = data.counted_quantity - batch.quantity_on_hand
    batch.quantity_on_hand = data.counted_quantity
    movement = StockMovement(
        pharmacy_id=pharmacy_id,
        product_id=batch.product_id,
        batch_id=batch.id,
        performed_by_user_id=user_id,
        movement_type=MovementType.COUNT,
        quantity_delta=delta,
        quantity_after=data.counted_quantity,
        note=data.note,
    )
    db.add(movement)
    db.commit()

    movement_id = movement.id
    return (
        _load_batch(db, pharmacy_id, batch_id),
        _load_movement(db, pharmacy_id, movement_id),
    )


def adjust_batch(
    db: Session,
    pharmacy_id: UUID,
    user_id: UUID,
    batch_id: UUID,
    data: AdjustmentRequest,
) -> tuple[InventoryBatch, StockMovement]:
    """Increase or decrease a batch with a required reason."""

    if data.quantity_delta == 0:
        raise InvalidAdjustmentError

    batch = _locked_batch(db, pharmacy_id, batch_id)
    new_quantity = batch.quantity_on_hand + data.quantity_delta
    if new_quantity < 0:
        raise InsufficientStockError
    if new_quantity > MAX_STOCK_QUANTITY:
        raise QuantityLimitError

    batch.quantity_on_hand = new_quantity
    movement = StockMovement(
        pharmacy_id=pharmacy_id,
        product_id=batch.product_id,
        batch_id=batch.id,
        performed_by_user_id=user_id,
        movement_type=MovementType.ADJUSTMENT,
        quantity_delta=data.quantity_delta,
        quantity_after=new_quantity,
        note=data.note,
    )
    db.add(movement)
    db.commit()

    movement_id = movement.id
    return (
        _load_batch(db, pharmacy_id, batch_id),
        _load_movement(db, pharmacy_id, movement_id),
    )


def list_movements(
    db: Session,
    pharmacy_id: UUID,
    *,
    product_id: UUID | None = None,
    batch_id: UUID | None = None,
    movement_type: MovementType | None = None,
    limit: int = 50,
) -> list[StockMovement]:
    """Return newest stock movements first, optionally filtered."""

    statement = (
        select(StockMovement)
        .options(
            joinedload(StockMovement.product),
            joinedload(StockMovement.batch),
            joinedload(StockMovement.performed_by),
        )
        .where(StockMovement.pharmacy_id == pharmacy_id)
    )
    if product_id is not None:
        statement = statement.where(StockMovement.product_id == product_id)
    if batch_id is not None:
        statement = statement.where(StockMovement.batch_id == batch_id)
    if movement_type is not None:
        statement = statement.where(StockMovement.movement_type == movement_type)

    statement = statement.order_by(
        StockMovement.created_at.desc(),
        StockMovement.id.desc(),
    ).limit(limit)
    return list(db.scalars(statement).all())


def inventory_summary(db: Session, pharmacy_id: UUID) -> InventorySummaryOut:
    """Calculate real inventory totals for the signed-in pharmacy."""

    today = today_in_tehran()
    near_limit = today + timedelta(days=NEAR_EXPIRY_DAYS)

    batches = list(
        db.scalars(
            select(InventoryBatch)
            .options(joinedload(InventoryBatch.product))
            .where(InventoryBatch.pharmacy_id == pharmacy_id)
        ).all()
    )

    in_stock = [batch for batch in batches if batch.quantity_on_hand > 0]
    inventory_value_irr = 0
    unpriced_batches = 0
    near_expiry_batches = 0
    expired_batches = 0
    sellable_quantity: dict[UUID, int] = defaultdict(int)

    for batch in in_stock:
        price = batch.product.purchase_price_irr
        if price is None:
            unpriced_batches += 1
        else:
            inventory_value_irr += batch.quantity_on_hand * price

        if batch.expiry_date < today:
            expired_batches += 1
        else:
            sellable_quantity[batch.product_id] += batch.quantity_on_hand
            if batch.expiry_date <= near_limit:
                near_expiry_batches += 1

    active_products = list(
        db.scalars(
            select(Product).where(
                Product.pharmacy_id == pharmacy_id,
                Product.is_archived.is_(False),
            )
        ).all()
    )
    low_stock_products = sum(
        1
        for product in active_products
        if sellable_quantity[product.id] < product.reorder_point
    )

    return InventorySummaryOut(
        in_stock_batches=len(in_stock),
        near_expiry_batches=near_expiry_batches,
        expired_batches=expired_batches,
        inventory_value_irr=inventory_value_irr,
        unpriced_batches=unpriced_batches,
        low_stock_products=low_stock_products,
        near_expiry_days=NEAR_EXPIRY_DAYS,
    )
