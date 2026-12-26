"""Inventory endpoints: batches, receiving, counts, adjustments, and history."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import InventoryAuth
from app.core.database import get_db
from app.models import MovementType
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
from app.schemas.reports import InventoryAlertsOut
from app.services import inventory_service, report_service
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/inventory", tags=["inventory"])

_ERROR_RESPONSES: dict[type[inventory_service.InventoryServiceError], tuple[int, str]] = {
    inventory_service.ProductNotFoundError: (
        status.HTTP_404_NOT_FOUND,
        "محصول مورد نظر پیدا نشد.",
    ),
    inventory_service.BatchNotFoundError: (
        status.HTTP_404_NOT_FOUND,
        "بچ مورد نظر پیدا نشد.",
    ),
    inventory_service.ArchivedProductError: (
        status.HTTP_409_CONFLICT,
        "امکان ثبت دریافت جدید برای محصول بایگانی‌شده وجود ندارد.",
    ),
    inventory_service.ExpiryInPastError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "تاریخ انقضای بچ نمی‌تواند پیش از امروز باشد.",
    ),
    inventory_service.DuplicateBatchNumberError: (
        status.HTTP_409_CONFLICT,
        "این شماره بچ برای این محصول قبلاً با تاریخ انقضای دیگری ثبت شده است.",
    ),
    inventory_service.QuantityLimitError: (
        status.HTTP_409_CONFLICT,
        "حداکثر موجودی هر بچ یک میلیون واحد است.",
    ),
    inventory_service.InsufficientStockError: (
        status.HTTP_409_CONFLICT,
        "موجودی این بچ برای این مقدار کاهش کافی نیست.",
    ),
    inventory_service.InvalidAdjustmentError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "مقدار اصلاح نمی‌تواند صفر باشد.",
    ),
}


def _pharmacy_id(auth: AuthContext) -> UUID:
    """Read the pharmacy from the session, never from request input."""

    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


def _http_error(exc: inventory_service.InventoryServiceError) -> HTTPException:
    status_code, detail = _ERROR_RESPONSES[type(exc)]
    return HTTPException(status_code=status_code, detail=detail)


@router.get(
    "/batches",
    response_model=list[InventoryBatchOut],
    summary="List or search stock batches",
)
def list_batches(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
    search: Annotated[str | None, Query(max_length=100)] = None,
    status: BatchFilter = "in_stock",
    product_id: UUID | None = None,
) -> list[InventoryBatchOut]:
    today = inventory_service.today_in_tehran()
    batches = inventory_service.list_batches(
        db,
        _pharmacy_id(auth),
        search=search,
        status=status,
        product_id=product_id,
    )
    return [inventory_service.batch_out(batch, today) for batch in batches]


@router.get(
    "/alerts",
    response_model=InventoryAlertsOut,
    summary="Low-stock, expired, and near-expiry alerts",
)
def inventory_alerts(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> InventoryAlertsOut:
    return report_service.inventory_alerts(db, _pharmacy_id(auth))


@router.post(
    "/receipts",
    response_model=InventoryOperationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Receive stock into a new or existing batch",
)
def receive_stock(
    payload: ReceiptRequest,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> InventoryOperationOut:
    try:
        batch, movement = inventory_service.receive_stock(
            db,
            _pharmacy_id(auth),
            auth.user.id,
            payload,
        )
    except inventory_service.InventoryServiceError as exc:
        raise _http_error(exc) from exc
    return inventory_service.operation_out(batch, movement)


@router.post(
    "/batches/{batch_id}/count",
    response_model=InventoryOperationOut,
    summary="Set a batch to its physically counted quantity",
)
def count_batch(
    batch_id: UUID,
    payload: CountRequest,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> InventoryOperationOut:
    try:
        batch, movement = inventory_service.count_batch(
            db,
            _pharmacy_id(auth),
            auth.user.id,
            batch_id,
            payload,
        )
    except inventory_service.InventoryServiceError as exc:
        raise _http_error(exc) from exc
    return inventory_service.operation_out(batch, movement)


@router.post(
    "/batches/{batch_id}/adjustments",
    response_model=InventoryOperationOut,
    summary="Increase or decrease a batch with a reason",
)
def adjust_batch(
    batch_id: UUID,
    payload: AdjustmentRequest,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> InventoryOperationOut:
    try:
        batch, movement = inventory_service.adjust_batch(
            db,
            _pharmacy_id(auth),
            auth.user.id,
            batch_id,
            payload,
        )
    except inventory_service.InventoryServiceError as exc:
        raise _http_error(exc) from exc
    return inventory_service.operation_out(batch, movement)


@router.get(
    "/movements",
    response_model=list[StockMovementOut],
    summary="List newest stock movements",
)
def list_movements(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
    product_id: UUID | None = None,
    batch_id: UUID | None = None,
    movement_type: MovementType | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[StockMovementOut]:
    movements = inventory_service.list_movements(
        db,
        _pharmacy_id(auth),
        product_id=product_id,
        batch_id=batch_id,
        movement_type=movement_type,
        limit=limit,
    )
    return [inventory_service.movement_out(movement) for movement in movements]


@router.get(
    "/summary",
    response_model=InventorySummaryOut,
    summary="Inventory totals for the dashboard",
)
def inventory_summary(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> InventorySummaryOut:
    return inventory_service.inventory_summary(db, _pharmacy_id(auth))
