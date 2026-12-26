"""Product catalog endpoints with tenant and role enforcement."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import ProductEditorAuth, ProductViewerAuth
from app.core.database import get_db
from app.schemas.products import (
    ProductCreateRequest,
    ProductOut,
    ProductStatus,
    ProductUpdateRequest,
)
from app.services import product_service
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/products", tags=["products"])


def _pharmacy_id(auth: AuthContext) -> UUID:
    """Read the pharmacy from the session, never from request input."""

    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


@router.get("", response_model=list[ProductOut], summary="List or search catalog products")
def list_products(
    auth: ProductViewerAuth,
    db: Session = Depends(get_db),
    search: Annotated[str | None, Query(max_length=100)] = None,
    status: ProductStatus = "active",
) -> list[ProductOut]:
    products = product_service.list_products(
        db,
        _pharmacy_id(auth),
        search=search,
        status=status,
    )
    return [ProductOut.model_validate(product) for product in products]


@router.post(
    "",
    response_model=ProductOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a product to the catalog",
)
def create_product(
    payload: ProductCreateRequest,
    auth: ProductEditorAuth,
    db: Session = Depends(get_db),
) -> ProductOut:
    try:
        product = product_service.create_product(
            db,
            _pharmacy_id(auth),
            payload,
        )
    except product_service.DuplicateBarcodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این بارکد قبلاً در این داروخانه ثبت شده است.",
        ) from exc

    return ProductOut.model_validate(product)


@router.patch(
    "/{product_id}",
    response_model=ProductOut,
    summary="Edit, archive, or restore a catalog product",
)
def update_product(
    product_id: UUID,
    payload: ProductUpdateRequest,
    auth: ProductEditorAuth,
    db: Session = Depends(get_db),
) -> ProductOut:
    try:
        product = product_service.update_product(
            db,
            _pharmacy_id(auth),
            product_id,
            payload,
        )
    except product_service.ProductNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="محصول مورد نظر پیدا نشد.",
        ) from exc
    except product_service.DuplicateBarcodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این بارکد قبلاً در این داروخانه ثبت شده است.",
        ) from exc

    return ProductOut.model_validate(product)
