"""Business rules for the pharmacy-to-pharmacy B2B marketplace.

Active listings are intentionally visible across pharmacies, but buyer/seller
identities beyond the pharmacy name, inquiries, and all management actions stay
scoped to the pharmacies involved. Listings and inquiries are never deleted.
"""

from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, contains_eager, joinedload

from app.core.text import normalize_digits
from app.models import (
    InquiryStatus,
    ListingStatus,
    MarketplaceInquiry,
    MarketplaceListing,
    Pharmacy,
)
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
from app.services.inventory_service import today_in_tehran


class MarketplaceServiceError(Exception):
    """Base class for expected marketplace failures."""


class ListingNotFoundError(MarketplaceServiceError):
    """The listing does not exist or is not owned by the signed-in pharmacy."""


class InquiryNotFoundError(MarketplaceServiceError):
    """The inquiry does not belong to the signed-in pharmacy as buyer or seller."""


class ExpiredListingDateError(MarketplaceServiceError):
    """A listing's expiry date cannot be before today in Tehran."""


class OwnListingInquiryError(MarketplaceServiceError):
    """A pharmacy cannot inquire about its own listing."""


class ListingClosedError(MarketplaceServiceError):
    """The listing is closed and cannot accept new inquiries or acceptances."""


class InquiryQuantityError(MarketplaceServiceError):
    """The requested quantity exceeds the listing's stated quantity."""


class DuplicatePendingInquiryError(MarketplaceServiceError):
    """The buyer pharmacy already has a pending inquiry for this listing."""


class InquiryAlreadyResolvedError(MarketplaceServiceError):
    """Only pending inquiries can change status."""


class InvalidInquiryTransitionError(MarketplaceServiceError):
    """The actor's side does not allow the requested inquiry status."""


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def listing_out(listing: MarketplaceListing, viewer_pharmacy_id: UUID) -> MarketplaceListingOut:
    """Convert an ORM listing (with seller_pharmacy loaded) to a public shape."""

    return MarketplaceListingOut(
        id=listing.id,
        title=listing.title,
        generic_name=listing.generic_name,
        category=listing.category,
        description=listing.description,
        quantity=listing.quantity,
        unit=listing.unit,
        unit_price_irr=listing.unit_price_irr,
        expiry_date=listing.expiry_date,
        status=listing.status,
        seller_pharmacy_name=listing.seller_pharmacy.name,
        is_own=listing.seller_pharmacy_id == viewer_pharmacy_id,
        price_recorded_at=listing.price_recorded_at,
        created_at=listing.created_at,
        updated_at=listing.updated_at,
    )


def inquiry_out(inquiry: MarketplaceInquiry, viewer_pharmacy_id: UUID) -> MarketplaceInquiryOut:
    """Convert an ORM inquiry scoped to the viewer's pharmacy."""

    listing = inquiry.listing
    is_seller = listing.seller_pharmacy_id == viewer_pharmacy_id
    return MarketplaceInquiryOut(
        id=inquiry.id,
        listing_id=listing.id,
        listing_title=listing.title,
        listing_unit=listing.unit,
        listing_unit_price_irr=listing.unit_price_irr,
        listing_status=listing.status,
        quantity=inquiry.quantity,
        message=inquiry.message,
        status=inquiry.status,
        seller_pharmacy_name=listing.seller_pharmacy.name,
        buyer_pharmacy_name=inquiry.buyer_pharmacy.name,
        created_by_name=inquiry.created_by.full_name,
        direction="received" if is_seller else "sent",
        created_at=inquiry.created_at,
        updated_at=inquiry.updated_at,
    )


def _validate_expiry(expiry_date: date | None) -> None:
    if expiry_date is not None and expiry_date < today_in_tehran():
        raise ExpiredListingDateError


def _load_visible_inquiry(
    db: Session,
    pharmacy_id: UUID,
    inquiry_id: UUID,
) -> MarketplaceInquiry | None:
    return db.scalar(
        select(MarketplaceInquiry)
        .join(MarketplaceInquiry.listing)
        .options(
            joinedload(MarketplaceInquiry.listing).joinedload(
                MarketplaceListing.seller_pharmacy
            ),
            joinedload(MarketplaceInquiry.buyer_pharmacy),
            joinedload(MarketplaceInquiry.created_by),
        )
        .where(
            MarketplaceInquiry.id == inquiry_id,
            or_(
                MarketplaceInquiry.buyer_pharmacy_id == pharmacy_id,
                MarketplaceListing.seller_pharmacy_id == pharmacy_id,
            ),
        )
    )


def list_active_listings(
    db: Session,
    pharmacy_id: UUID,
    *,
    search: str | None = None,
) -> list[MarketplaceListingOut]:
    """Browse active listings from every pharmacy, with optional text search."""

    statement = (
        select(MarketplaceListing)
        .join(MarketplaceListing.seller_pharmacy)
        .options(contains_eager(MarketplaceListing.seller_pharmacy))
        .where(MarketplaceListing.status == ListingStatus.ACTIVE)
    )

    raw_search = (search or "").strip()
    if raw_search:
        variants = {raw_search, normalize_digits(raw_search)}
        conditions = []
        for variant in variants:
            pattern = f"%{_escape_like(variant)}%"
            for column in (
                MarketplaceListing.title,
                MarketplaceListing.generic_name,
                MarketplaceListing.category,
                MarketplaceListing.description,
                Pharmacy.name,
            ):
                conditions.append(column.ilike(pattern, escape="\\"))
        statement = statement.where(or_(*conditions))

    statement = statement.order_by(
        MarketplaceListing.created_at.desc(),
        MarketplaceListing.id.desc(),
    )
    listings = list(db.scalars(statement).all())
    return [listing_out(listing, pharmacy_id) for listing in listings]


def list_my_listings(
    db: Session,
    pharmacy_id: UUID,
    *,
    status: ListingStatusFilter = "all",
) -> list[MarketplaceListingOut]:
    """List every listing owned by the signed-in pharmacy."""

    statement = (
        select(MarketplaceListing)
        .join(MarketplaceListing.seller_pharmacy)
        .options(contains_eager(MarketplaceListing.seller_pharmacy))
        .where(MarketplaceListing.seller_pharmacy_id == pharmacy_id)
    )
    if status == "active":
        statement = statement.where(MarketplaceListing.status == ListingStatus.ACTIVE)
    elif status == "closed":
        statement = statement.where(MarketplaceListing.status == ListingStatus.CLOSED)

    statement = statement.order_by(
        MarketplaceListing.created_at.desc(),
        MarketplaceListing.id.desc(),
    )
    listings = list(db.scalars(statement).all())
    return [listing_out(listing, pharmacy_id) for listing in listings]


def create_listing(
    db: Session,
    pharmacy_id: UUID,
    user_id: UUID,
    data: ListingCreateRequest,
) -> MarketplaceListingOut:
    """Publish an active listing owned by the signed-in pharmacy."""

    _validate_expiry(data.expiry_date)
    listing = MarketplaceListing(
        seller_pharmacy_id=pharmacy_id,
        created_by_user_id=user_id,
        **data.model_dump(),
        status=ListingStatus.ACTIVE,
    )
    db.add(listing)
    db.commit()
    db.refresh(listing)
    return listing_out(listing, pharmacy_id)


def update_listing(
    db: Session,
    pharmacy_id: UUID,
    listing_id: UUID,
    data: ListingUpdateRequest,
) -> MarketplaceListingOut:
    """Edit, close, or reopen one of the signed-in pharmacy's listings."""

    listing = db.scalar(
        select(MarketplaceListing)
        .options(joinedload(MarketplaceListing.seller_pharmacy))
        .where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.seller_pharmacy_id == pharmacy_id,
        )
    )
    if listing is None:
        raise ListingNotFoundError

    changes = data.model_dump(include=set(data.model_fields_set))
    if "expiry_date" in changes:
        _validate_expiry(changes["expiry_date"])

    for field_name, value in changes.items():
        setattr(listing, field_name, value)
    if "unit_price_irr" in changes:
        listing.price_recorded_at = datetime.now(UTC)

    db.commit()
    db.refresh(listing)
    return listing_out(listing, pharmacy_id)


def create_inquiry(
    db: Session,
    pharmacy_id: UUID,
    user_id: UUID,
    listing_id: UUID,
    data: InquiryCreateRequest,
) -> MarketplaceInquiryOut:
    """Send a purchase inquiry from the signed-in pharmacy for another's listing."""

    listing = db.scalar(
        select(MarketplaceListing)
        .options(joinedload(MarketplaceListing.seller_pharmacy))
        .where(MarketplaceListing.id == listing_id)
    )
    if listing is None:
        raise ListingNotFoundError
    if listing.seller_pharmacy_id == pharmacy_id:
        raise OwnListingInquiryError
    if listing.status != ListingStatus.ACTIVE:
        raise ListingClosedError
    if data.quantity > listing.quantity:
        raise InquiryQuantityError

    existing_pending = db.scalar(
        select(MarketplaceInquiry.id).where(
            MarketplaceInquiry.listing_id == listing_id,
            MarketplaceInquiry.buyer_pharmacy_id == pharmacy_id,
            MarketplaceInquiry.status == InquiryStatus.PENDING,
        )
    )
    if existing_pending is not None:
        raise DuplicatePendingInquiryError

    inquiry = MarketplaceInquiry(
        listing_id=listing_id,
        buyer_pharmacy_id=pharmacy_id,
        created_by_user_id=user_id,
        quantity=data.quantity,
        message=data.message,
        status=InquiryStatus.PENDING,
    )
    db.add(inquiry)
    db.commit()
    loaded = _load_visible_inquiry(db, pharmacy_id, inquiry.id)
    if loaded is None:  # pragma: no cover - just committed
        raise InquiryNotFoundError
    return inquiry_out(loaded, pharmacy_id)


def list_inquiries(
    db: Session,
    pharmacy_id: UUID,
    *,
    scope: InquiryScope = "received",
) -> list[MarketplaceInquiryOut]:
    """List received inquiries for own listings or sent inquiries as a buyer."""

    statement = (
        select(MarketplaceInquiry)
        .join(MarketplaceInquiry.listing)
        .options(
            joinedload(MarketplaceInquiry.listing).joinedload(
                MarketplaceListing.seller_pharmacy
            ),
            joinedload(MarketplaceInquiry.buyer_pharmacy),
            joinedload(MarketplaceInquiry.created_by),
        )
    )
    if scope == "received":
        statement = statement.where(MarketplaceListing.seller_pharmacy_id == pharmacy_id)
    else:
        statement = statement.where(MarketplaceInquiry.buyer_pharmacy_id == pharmacy_id)

    statement = statement.order_by(
        MarketplaceInquiry.created_at.desc(),
        MarketplaceInquiry.id.desc(),
    )
    inquiries = list(db.scalars(statement).all())
    return [inquiry_out(inquiry, pharmacy_id) for inquiry in inquiries]


def update_inquiry(
    db: Session,
    pharmacy_id: UUID,
    inquiry_id: UUID,
    data: InquiryUpdateRequest,
) -> MarketplaceInquiryOut:
    """Seller accepts/declines a pending inquiry; buyer may withdraw its own."""

    inquiry = _load_visible_inquiry(db, pharmacy_id, inquiry_id)
    if inquiry is None:
        raise InquiryNotFoundError
    if inquiry.status != InquiryStatus.PENDING:
        raise InquiryAlreadyResolvedError

    is_seller = inquiry.listing.seller_pharmacy_id == pharmacy_id
    target = InquiryStatus(data.status)
    if is_seller:
        if target == InquiryStatus.WITHDRAWN:
            raise InvalidInquiryTransitionError
        if target == InquiryStatus.ACCEPTED and inquiry.listing.status != ListingStatus.ACTIVE:
            raise ListingClosedError
    elif target != InquiryStatus.WITHDRAWN:
        raise InvalidInquiryTransitionError

    inquiry.status = target
    db.commit()
    db.refresh(inquiry)
    return inquiry_out(inquiry, pharmacy_id)
