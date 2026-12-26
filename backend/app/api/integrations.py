"""Owner-managed integration API keys and read-only external feeds."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import IntegrationAuth, OwnerAuth
from app.core.database import get_db
from app.core.growth import (
    ANALYSIS_DEFAULT_WINDOW_DAYS,
    ANALYSIS_MAX_WINDOW_DAYS,
    ANALYSIS_MIN_WINDOW_DAYS,
)
from app.schemas.integrations import ApiKeyCreateOut, ApiKeyCreateRequest, ApiKeyOut
from app.schemas.intelligence import InventoryAnalysisOut
from app.schemas.reports import InventoryAlertsOut
from app.services import (
    integration_service,
    intelligence_service,
    report_service,
)
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/integrations", tags=["integrations"])


def _pharmacy_id(auth: AuthContext) -> UUID:
    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


@router.get(
    "/api-keys",
    response_model=list[ApiKeyOut],
    summary="List the pharmacy's integration API keys",
)
def list_api_keys(
    auth: OwnerAuth,
    db: Session = Depends(get_db),
) -> list[ApiKeyOut]:
    return integration_service.list_api_keys(db, _pharmacy_id(auth))


@router.post(
    "/api-keys",
    response_model=ApiKeyCreateOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a read-only integration API key (secret shown once)",
)
def create_api_key(
    payload: ApiKeyCreateRequest,
    auth: OwnerAuth,
    db: Session = Depends(get_db),
) -> ApiKeyCreateOut:
    try:
        return integration_service.create_api_key(
            db,
            _pharmacy_id(auth),
            auth.user,
            payload,
        )
    except integration_service.ApiKeyLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="حداکثر ۱۰ کلید فعال برای هر داروخانه مجاز است.",
        ) from exc


@router.post(
    "/api-keys/{key_id}/revoke",
    response_model=ApiKeyOut,
    summary="Revoke an integration API key immediately",
)
def revoke_api_key(
    key_id: UUID,
    auth: OwnerAuth,
    db: Session = Depends(get_db),
) -> ApiKeyOut:
    try:
        return integration_service.revoke_api_key(db, _pharmacy_id(auth), key_id)
    except integration_service.ApiKeyNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کلید اتصال مورد نظر پیدا نشد.",
        ) from exc


@router.get(
    "/feed/alerts",
    response_model=InventoryAlertsOut,
    summary="External feed: inventory alerts for the key's pharmacy",
)
def feed_alerts(
    integration: IntegrationAuth,
    db: Session = Depends(get_db),
) -> InventoryAlertsOut:
    return report_service.inventory_alerts(db, integration.pharmacy_id)


@router.get(
    "/feed/inventory-analysis",
    response_model=InventoryAnalysisOut,
    summary="External feed: deterministic inventory analysis for the key's pharmacy",
)
def feed_inventory_analysis(
    integration: IntegrationAuth,
    db: Session = Depends(get_db),
    window_days: Annotated[
        int, Query(ge=ANALYSIS_MIN_WINDOW_DAYS, le=ANALYSIS_MAX_WINDOW_DAYS)
    ] = ANALYSIS_DEFAULT_WINDOW_DAYS,
) -> InventoryAnalysisOut:
    return intelligence_service.inventory_analysis(
        db,
        integration.pharmacy_id,
        window_days=window_days,
    )
