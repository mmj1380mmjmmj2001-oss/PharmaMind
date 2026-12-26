"""Guardrailed, deterministic inventory analysis endpoint."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import ReportAuth
from app.core.database import get_db
from app.core.growth import (
    ANALYSIS_DEFAULT_WINDOW_DAYS,
    ANALYSIS_MAX_WINDOW_DAYS,
    ANALYSIS_MIN_WINDOW_DAYS,
)
from app.schemas.intelligence import InventoryAnalysisOut
from app.services import intelligence_service
from app.services.auth_service import AuthContext

router = APIRouter(prefix="/intelligence", tags=["intelligence"])


def _pharmacy_id(auth: AuthContext) -> UUID:
    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


@router.get(
    "/inventory-analysis",
    response_model=InventoryAnalysisOut,
    summary="Deterministic inventory analysis with Persian insights",
)
def inventory_analysis(
    auth: ReportAuth,
    db: Session = Depends(get_db),
    window_days: Annotated[
        int, Query(ge=ANALYSIS_MIN_WINDOW_DAYS, le=ANALYSIS_MAX_WINDOW_DAYS)
    ] = ANALYSIS_DEFAULT_WINDOW_DAYS,
) -> InventoryAnalysisOut:
    return intelligence_service.inventory_analysis(
        db,
        _pharmacy_id(auth),
        window_days=window_days,
    )
