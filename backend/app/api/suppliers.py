"""Supplier directory endpoints with tenant and role enforcement."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import InventoryAuth, ProductEditorAuth
from app.core.database import get_db
from app.schemas.suppliers import (
    SupplierCreateRequest,
    SupplierOut,
    SupplierStatus,
    SupplierUpdateRequest,
)
from app.services import supplier_service
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/suppliers", tags=["suppliers"])


def _pharmacy_id(auth: AuthContext) -> UUID:
    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


@router.get("", response_model=list[SupplierOut], summary="List or search suppliers")
def list_suppliers(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
    search: Annotated[str | None, Query(max_length=100)] = None,
    status: SupplierStatus = "active",
) -> list[SupplierOut]:
    suppliers = supplier_service.list_suppliers(
        db,
        _pharmacy_id(auth),
        search=search,
        status=status,
    )
    return [SupplierOut.model_validate(supplier) for supplier in suppliers]


@router.post(
    "",
    response_model=SupplierOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a supplier",
)
def create_supplier(
    payload: SupplierCreateRequest,
    auth: ProductEditorAuth,
    db: Session = Depends(get_db),
) -> SupplierOut:
    try:
        supplier = supplier_service.create_supplier(db, _pharmacy_id(auth), payload)
    except supplier_service.DuplicateSupplierNameError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این نام تأمین‌کننده قبلاً در این داروخانه ثبت شده است.",
        ) from exc
    return SupplierOut.model_validate(supplier)


@router.patch(
    "/{supplier_id}",
    response_model=SupplierOut,
    summary="Edit, archive, or restore a supplier",
)
def update_supplier(
    supplier_id: UUID,
    payload: SupplierUpdateRequest,
    auth: ProductEditorAuth,
    db: Session = Depends(get_db),
) -> SupplierOut:
    try:
        supplier = supplier_service.update_supplier(
            db,
            _pharmacy_id(auth),
            supplier_id,
            payload,
        )
    except supplier_service.SupplierNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="تأمین‌کننده مورد نظر پیدا نشد.",
        ) from exc
    except supplier_service.DuplicateSupplierNameError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این نام تأمین‌کننده قبلاً در این داروخانه ثبت شده است.",
        ) from exc
    return SupplierOut.model_validate(supplier)
