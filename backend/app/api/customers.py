"""Loyalty customer and append-only points ledger endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import InventoryAuth
from app.core.database import get_db
from app.schemas.customers import (
    CustomerCreateRequest,
    CustomerLoyaltyOperationOut,
    CustomerOut,
    CustomerStatus,
    CustomerUpdateRequest,
    LoyaltyTransactionCreateRequest,
    LoyaltyTransactionOut,
)
from app.services import customer_service
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/customers", tags=["customers"])

_ERROR_RESPONSES: dict[type[customer_service.CustomerServiceError], tuple[int, str]] = {
    customer_service.CustomerNotFoundError: (
        status.HTTP_404_NOT_FOUND,
        "مشتری مورد نظر پیدا نشد.",
    ),
    customer_service.DuplicateCustomerMobileError: (
        status.HTTP_409_CONFLICT,
        "این شماره موبایل قبلاً برای مشتری دیگری در این داروخانه ثبت شده است.",
    ),
    customer_service.ArchivedCustomerError: (
        status.HTTP_409_CONFLICT,
        "امکان ثبت امتیاز برای مشتری بایگانی‌شده وجود ندارد.",
    ),
    customer_service.InsufficientLoyaltyPointsError: (
        status.HTTP_409_CONFLICT,
        "امتیاز مشتری برای این مقدار کاهش کافی نیست.",
    ),
    customer_service.LoyaltyLimitError: (
        status.HTTP_409_CONFLICT,
        "سقف امتیاز باشگاه مشتریان ۱۰٬۰۰۰٬۰۰۰ امتیاز است.",
    ),
}


def _pharmacy_id(auth: AuthContext) -> UUID:
    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


def _http_error(exc: customer_service.CustomerServiceError) -> HTTPException:
    status_code, detail = _ERROR_RESPONSES[type(exc)]
    return HTTPException(status_code=status_code, detail=detail)


@router.get("", response_model=list[CustomerOut], summary="List or search loyalty customers")
def list_customers(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
    search: Annotated[str | None, Query(max_length=100)] = None,
    status: CustomerStatus = "active",
) -> list[CustomerOut]:
    customers = customer_service.list_customers(
        db,
        _pharmacy_id(auth),
        search=search,
        status=status,
    )
    return [CustomerOut.model_validate(customer) for customer in customers]


@router.post(
    "",
    response_model=CustomerOut,
    status_code=status.HTTP_201_CREATED,
    summary="Enroll a loyalty customer",
)
def create_customer(
    payload: CustomerCreateRequest,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> CustomerOut:
    try:
        customer = customer_service.create_customer(db, _pharmacy_id(auth), payload)
    except customer_service.CustomerServiceError as exc:
        raise _http_error(exc) from exc
    return CustomerOut.model_validate(customer)


@router.patch(
    "/{customer_id}",
    response_model=CustomerOut,
    summary="Edit, archive, or restore a loyalty customer",
)
def update_customer(
    customer_id: UUID,
    payload: CustomerUpdateRequest,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> CustomerOut:
    try:
        customer = customer_service.update_customer(
            db,
            _pharmacy_id(auth),
            customer_id,
            payload,
        )
    except customer_service.CustomerServiceError as exc:
        raise _http_error(exc) from exc
    return CustomerOut.model_validate(customer)


@router.get(
    "/{customer_id}/transactions",
    response_model=list[LoyaltyTransactionOut],
    summary="List newest loyalty ledger entries for a customer",
)
def list_loyalty_transactions(
    customer_id: UUID,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[LoyaltyTransactionOut]:
    try:
        return customer_service.list_loyalty_transactions(
            db,
            _pharmacy_id(auth),
            customer_id,
            limit=limit,
        )
    except customer_service.CustomerServiceError as exc:
        raise _http_error(exc) from exc


@router.post(
    "/{customer_id}/transactions",
    response_model=CustomerLoyaltyOperationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Earn, redeem, or adjust loyalty points with a reason",
)
def add_loyalty_transaction(
    customer_id: UUID,
    payload: LoyaltyTransactionCreateRequest,
    auth: InventoryAuth,
    db: Session = Depends(get_db),
) -> CustomerLoyaltyOperationOut:
    try:
        customer, transaction = customer_service.add_loyalty_transaction(
            db,
            _pharmacy_id(auth),
            auth.user,
            customer_id,
            payload,
        )
    except customer_service.CustomerServiceError as exc:
        raise _http_error(exc) from exc
    customer_out, transaction_out = customer_service.customer_loyalty_out(
        customer, transaction
    )
    return CustomerLoyaltyOperationOut(
        customer=customer_out,
        transaction=transaction_out,
    )
