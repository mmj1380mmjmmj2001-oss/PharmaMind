"""Owner-only endpoints for managing users inside the owner's own pharmacy."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import OwnerAuth
from app.core.database import get_db
from app.schemas.auth import UserOut
from app.schemas.staff import StaffCreateRequest, StaffUpdateRequest
from app.services import staff_service

router = APIRouter(prefix="/staff", tags=["staff"])


def _owner_pharmacy_id(auth: OwnerAuth) -> UUID:
    """Read the pharmacy from the session, never from the request body."""

    if auth.user.pharmacy_id is None:
        # The database constraint prevents this for owners; keep a safe guard.
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


@router.get("", response_model=list[UserOut], summary="List users in the owner's pharmacy")
def list_staff(auth: OwnerAuth, db: Session = Depends(get_db)) -> list[UserOut]:
    members = staff_service.list_staff(db, _owner_pharmacy_id(auth))
    return [UserOut.model_validate(member) for member in members]


@router.post(
    "",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a manager or employee account",
)
def create_staff_member(
    payload: StaffCreateRequest,
    auth: OwnerAuth,
    db: Session = Depends(get_db),
) -> UserOut:
    try:
        staff_member = staff_service.create_staff_member(
            db,
            _owner_pharmacy_id(auth),
            payload,
        )
    except staff_service.StaffMobileAlreadyExistsError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این شماره موبایل قبلاً در سامانه ثبت شده است.",
        ) from exc

    return UserOut.model_validate(staff_member)


@router.patch(
    "/{staff_id}",
    response_model=UserOut,
    summary="Change a staff member's role or active state",
)
def update_staff_member(
    staff_id: UUID,
    payload: StaffUpdateRequest,
    auth: OwnerAuth,
    db: Session = Depends(get_db),
) -> UserOut:
    try:
        staff_member = staff_service.update_staff_member(
            db,
            _owner_pharmacy_id(auth),
            staff_id,
            payload,
        )
    except staff_service.StaffMemberNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کاربر مورد نظر پیدا نشد.",
        ) from exc
    except staff_service.OwnerAccountProtectedError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="حساب مالک داروخانه از این بخش قابل تغییر نیست.",
        ) from exc

    return UserOut.model_validate(staff_member)
