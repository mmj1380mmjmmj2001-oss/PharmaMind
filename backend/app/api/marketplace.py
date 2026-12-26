"""B2B marketplace endpoints for listings and purchase inquiries."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import InventoryAuth, ReportAuth
from app.core.database import get_db
from app.schemas.marketplace import (
    InquiryCreateRequest,
    InquiryScope,
    InquiryUpdateRequest,
    ListingCreateRequest,
    ListingStatusFilter,
    ListingUpdateRequest,
    MarketplaceInquiryOut,
    MarketplaceListingOut,
)
from app.services import marketplace_service
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/marketplace", tags=["marketplace"])

_ERROR_RESPONSES: dict[type[marketplace_service.MarketplaceServiceError], tuple[int, str]] = {
    marketplace_service.ListingNotFoundError: (
        status.HTTP_404_NOT_FOUND,
        "آگهی مورد نظر پیدا نشد.",
    ),
    marketplace_service.InquiryNotFoundError: (
        status.HTTP_404_NOT_FOUND,
        "درخواست مورد نظر پیدا نشد.",
    ),
    marketplace_service.ExpiredListingDateError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "تاریخ انقضای آگهی نمی‌تواند پیش از امروز باشد.",
    ),
    marketplace_service.OwnListingInquiryError: (
        status.HTTP_409_CONFLICT,
        "امکان ثبت درخواست برای آگهی داروخانه خودتان وجود ندارد.",
    ),
    marketplace_service.ListingClosedError: (
        status.HTTP_409_CONFLICT,
        "این آگهی بسته شده است.",
    ),
    marketplace_service.InquiryQuantityError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "تعداد درخواستی بیشتر از مقدار اعلام‌شده در آگهی است.",
    ),
    marketplace_service.DuplicatePendingInquiryError: (
        status.HTTP_409_CONFLICT,
        "شما یک درخواست در انتظار بررسی برای این آگهی دارید.",
    ),
    marketplace_service.InquiryAlreadyResolvedError: (
        status.HTTP_409_CONFLICT,
        "این درخواست قبلاً بررسی یا بسته شده است.",
    ),
    marketplace_service.InvalidInquiryTransitionError: (
        status.HTTP_409_CONFLICT,
        "تغییر وضعیت درخواست برای این نقش مجاز نیست.",
    ),
}


def _pharmacy_id(auth: AuthContext) -> UUID:
    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


def _http_error(exc: marketplace_service.MarketplaceServiceError) -> HTTPException:
    status_code, detail = _ERROR_RESPONSES[type(exc)]
    return HTTPException(status_code=status_code, detail=detail)


@router.get(
    "/listings",
    response_model=list[MarketplaceListingOut],
    summary="Browse active marketplace listings from all pharmacies",
)
def browse_listings(
    auth: InventoryAuth,
    db: Session = Depends(get_db),
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> list[MarketplaceListingOut]:
    return marketplace_service.list_active_listings(
        db,
        _pharmacy_id(auth),
        search=search,
    )


@router.get(
    "/listings/mine",
    response_model=list[MarketplaceListingOut],
    summary="List the signed-in pharmacy's own listings",
)
def my_listings(
    auth: ReportAuth,
    db: Session = Depends(get_db),
    status: ListingStatusFilter = "all",
) -> list[MarketplaceListingOut]:
    return marketplace_service.list_my_listings(db, _pharmacy_id(auth), status=status)


@router.post(
    "/listings",
    response_model=MarketplaceListingOut,
    status_code=status.HTTP_201_CREATED,
    summary="Publish a surplus stock listing",
)
def create_listing(
    payload: ListingCreateRequest,
    auth: ReportAuth,
    db: Session = Depends(get_db),
) -> MarketplaceListingOut:
    try:
        return marketplace_service.create_listing(
            db,
            _pharmacy_id(auth),
            auth.user.id,
            payload,
        )
    except marketplace_service.MarketplaceServiceError as exc:
        raise _http_error(exc) from exc


@router.patch(
    "/listings/{listing_id}",
    response_model=MarketplaceListingOut,
    summary="Edit, close, or reopen an own listing",
)
def update_listing(
    listing_id: UUID,
    payload: ListingUpdateRequest,
    auth: ReportAuth,
    db: Session = Depends(get_db),
) -> MarketplaceListingOut:
    try:
        return marketplace_service.update_listing(
            db,
            _pharmacy_id(auth),
            listing_id,
            payload,
        )
    except marketplace_service.MarketplaceServiceError as exc:
        raise _http_error(exc) from exc


@router.get(
    "/inquiries",
    response_model=list[MarketplaceInquiryOut],
    summary="List received or sent purchase inquiries",
)
def list_inquiries(
    auth: ReportAuth,
    db: Session = Depends(get_db),
    scope: InquiryScope = "received",
) -> list[MarketplaceInquiryOut]:
    return marketplace_service.list_inquiries(
        db,
        _pharmacy_id(auth),
        scope=scope,
    )


@router.post(
    "/listings/{listing_id}/inquiries",
    response_model=MarketplaceInquiryOut,
    status_code=status.HTTP_201_CREATED,
    summary="Send a purchase inquiry for another pharmacy's listing",
)
def create_inquiry(
    listing_id: UUID,
    payload: InquiryCreateRequest,
    auth: ReportAuth,
    db: Session = Depends(get_db),
) -> MarketplaceInquiryOut:
    try:
        return marketplace_service.create_inquiry(
            db,
            _pharmacy_id(auth),
            auth.user.id,
            listing_id,
            payload,
        )
    except marketplace_service.MarketplaceServiceError as exc:
        raise _http_error(exc) from exc


@router.patch(
    "/inquiries/{inquiry_id}",
    response_model=MarketplaceInquiryOut,
    summary="Accept, decline, or withdraw a pending inquiry",
)
def update_inquiry(
    inquiry_id: UUID,
    payload: InquiryUpdateRequest,
    auth: ReportAuth,
    db: Session = Depends(get_db),
) -> MarketplaceInquiryOut:
    try:
        return marketplace_service.update_inquiry(
            db,
            _pharmacy_id(auth),
            inquiry_id,
            payload,
        )
    except marketplace_service.MarketplaceServiceError as exc:
        raise _http_error(exc) from exc
