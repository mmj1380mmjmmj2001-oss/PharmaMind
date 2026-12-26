"""Business rules for managing staff inside one pharmacy.

The pharmacy is always supplied by the authenticated owner's session. No
function accepts a target pharmacy from request input, so one pharmacy cannot
read or modify another pharmacy's users.
"""

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import case, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.phone import normalize_iranian_mobile
from app.core.security import hash_password
from app.models import User, UserRole, UserSession
from app.schemas.staff import StaffCreateRequest, StaffUpdateRequest


class StaffServiceError(Exception):
    """Base class for expected staff-management failures."""


class StaffMemberNotFoundError(StaffServiceError):
    """Raised when the target user does not exist in the owner's pharmacy."""


class OwnerAccountProtectedError(StaffServiceError):
    """Raised when an owner tries to change the owner account via staff tools."""


class StaffMobileAlreadyExistsError(StaffServiceError):
    """Raised when the mobile number is already registered anywhere."""


def list_staff(db: Session, pharmacy_id: UUID) -> list[User]:
    """Return every user in one pharmacy, with the owner listed first."""

    statement = (
        select(User)
        .where(User.pharmacy_id == pharmacy_id)
        .order_by(
            case((User.role == UserRole.OWNER, 0), else_=1),
            User.created_at,
            User.full_name,
        )
    )
    return list(db.scalars(statement).all())


def create_staff_member(
    db: Session,
    pharmacy_id: UUID,
    data: StaffCreateRequest,
) -> User:
    """Create an active manager or employee in the owner's pharmacy."""

    mobile_number = normalize_iranian_mobile(data.mobile_number)

    existing_user_id = db.scalar(select(User.id).where(User.mobile_number == mobile_number))
    if existing_user_id is not None:
        raise StaffMobileAlreadyExistsError

    staff_member = User(
        pharmacy_id=pharmacy_id,
        full_name=data.full_name,
        mobile_number=mobile_number,
        password_hash=hash_password(data.password),
        role=UserRole(data.role),
        is_active=True,
    )
    db.add(staff_member)

    try:
        db.commit()
    except IntegrityError as exc:
        # Handles two simultaneous creations with the same mobile number.
        db.rollback()
        raise StaffMobileAlreadyExistsError from exc

    db.refresh(staff_member)
    return staff_member


def update_staff_member(
    db: Session,
    pharmacy_id: UUID,
    staff_id: UUID,
    data: StaffUpdateRequest,
) -> User:
    """Change a staff member's role or active state inside the owner's pharmacy.

    Deactivating a user also revokes all of that user's open sessions. If the
    user is reactivated later, they must log in again to get a fresh session.
    """

    staff_member = db.scalar(
        select(User).where(User.id == staff_id, User.pharmacy_id == pharmacy_id)
    )
    if staff_member is None:
        raise StaffMemberNotFoundError

    if staff_member.role is UserRole.OWNER:
        raise OwnerAccountProtectedError

    if "role" in data.model_fields_set and data.role is not None:
        staff_member.role = UserRole(data.role)

    if "is_active" in data.model_fields_set and data.is_active is not None:
        was_active = staff_member.is_active
        staff_member.is_active = data.is_active

        if was_active and not data.is_active:
            db.execute(
                update(UserSession)
                .where(
                    UserSession.user_id == staff_member.id,
                    UserSession.revoked_at.is_(None),
                )
                .values(revoked_at=datetime.now(UTC))
            )

    db.commit()
    db.refresh(staff_member)
    return staff_member
