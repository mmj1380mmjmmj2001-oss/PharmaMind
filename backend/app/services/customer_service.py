"""Business rules for loyalty customers and their append-only points ledger.

Every query filters by the pharmacy_id supplied by the authenticated session.
A points change locks the customer row, appends one ledger entry, and updates
the customer's balance in the same transaction.
"""

from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.growth import MAX_LOYALTY_POINTS
from app.core.text import normalize_digits
from app.models import Customer, LoyaltyTransaction, User
from app.schemas.customers import (
    CustomerCreateRequest,
    CustomerOut,
    CustomerStatus,
    CustomerUpdateRequest,
    LoyaltyTransactionCreateRequest,
    LoyaltyTransactionOut,
)


class CustomerServiceError(Exception):
    """Base class for expected customer and loyalty failures."""


class CustomerNotFoundError(CustomerServiceError):
    """The customer does not exist in the signed-in pharmacy."""


class DuplicateCustomerMobileError(CustomerServiceError):
    """Another customer in the pharmacy already has this mobile number."""


class ArchivedCustomerError(CustomerServiceError):
    """Points cannot be changed for an archived customer."""


class InsufficientLoyaltyPointsError(CustomerServiceError):
    """A redemption would make the customer's balance negative."""


class LoyaltyLimitError(CustomerServiceError):
    """A change would exceed the maximum supported points balance."""


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _mobile_in_use(
    db: Session,
    pharmacy_id: UUID,
    mobile_number: str,
    *,
    exclude_id: UUID | None = None,
) -> bool:
    statement = select(Customer.id).where(
        Customer.pharmacy_id == pharmacy_id,
        Customer.mobile_number == mobile_number,
    )
    if exclude_id is not None:
        statement = statement.where(Customer.id != exclude_id)
    return db.scalar(statement) is not None


def loyalty_transaction_out(transaction: LoyaltyTransaction) -> LoyaltyTransactionOut:
    """Convert an ORM ledger entry (with performed_by loaded) safely."""

    return LoyaltyTransactionOut(
        id=transaction.id,
        customer_id=transaction.customer_id,
        transaction_type=transaction.transaction_type,
        points_delta=transaction.points_delta,
        points_after=transaction.points_after,
        note=transaction.note,
        performed_by_name=transaction.performed_by.full_name,
        performed_by_role=transaction.performed_by.role,
        created_at=transaction.created_at,
    )


def list_customers(
    db: Session,
    pharmacy_id: UUID,
    *,
    search: str | None = None,
    status: CustomerStatus = "active",
) -> list[Customer]:
    """Return loyalty customers for one pharmacy filtered by status and search."""

    statement = select(Customer).where(Customer.pharmacy_id == pharmacy_id)
    if status == "active":
        statement = statement.where(Customer.is_archived.is_(False))
    elif status == "archived":
        statement = statement.where(Customer.is_archived.is_(True))

    raw_search = (search or "").strip()
    if raw_search:
        variants = {raw_search, normalize_digits(raw_search)}
        conditions = []
        for variant in variants:
            pattern = f"%{_escape_like(variant)}%"
            for column in (Customer.full_name, Customer.mobile_number, Customer.notes):
                conditions.append(column.ilike(pattern, escape="\\"))
        statement = statement.where(or_(*conditions))

    statement = statement.order_by(Customer.full_name.asc(), Customer.id.asc())
    return list(db.scalars(statement).all())


def create_customer(
    db: Session,
    pharmacy_id: UUID,
    data: CustomerCreateRequest,
) -> Customer:
    """Create an active loyalty customer inside the signed-in pharmacy."""

    if _mobile_in_use(db, pharmacy_id, data.mobile_number):
        raise DuplicateCustomerMobileError

    customer = Customer(
        pharmacy_id=pharmacy_id,
        **data.model_dump(),
        loyalty_points=0,
        is_archived=False,
    )
    db.add(customer)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateCustomerMobileError from exc
    db.refresh(customer)
    return customer


def update_customer(
    db: Session,
    pharmacy_id: UUID,
    customer_id: UUID,
    data: CustomerUpdateRequest,
) -> Customer:
    """Edit, archive, or restore a loyalty customer."""

    customer = db.scalar(
        select(Customer).where(
            Customer.id == customer_id,
            Customer.pharmacy_id == pharmacy_id,
        )
    )
    if customer is None:
        raise CustomerNotFoundError

    changes = data.model_dump(include=set(data.model_fields_set))
    if "mobile_number" in changes and _mobile_in_use(
        db, pharmacy_id, changes["mobile_number"], exclude_id=customer_id
    ):
        raise DuplicateCustomerMobileError

    for field_name, value in changes.items():
        setattr(customer, field_name, value)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateCustomerMobileError from exc
    db.refresh(customer)
    return customer


def list_loyalty_transactions(
    db: Session,
    pharmacy_id: UUID,
    customer_id: UUID,
    *,
    limit: int = 50,
) -> list[LoyaltyTransactionOut]:
    """List newest-first ledger entries for one pharmacy-owned customer."""

    customer_exists = db.scalar(
        select(Customer.id).where(
            Customer.id == customer_id,
            Customer.pharmacy_id == pharmacy_id,
        )
    )
    if customer_exists is None:
        raise CustomerNotFoundError

    transactions = list(
        db.scalars(
            select(LoyaltyTransaction)
            .options(joinedload(LoyaltyTransaction.performed_by))
            .where(
                LoyaltyTransaction.pharmacy_id == pharmacy_id,
                LoyaltyTransaction.customer_id == customer_id,
            )
            .order_by(
                LoyaltyTransaction.created_at.desc(),
                LoyaltyTransaction.id.desc(),
            )
            .limit(limit)
        ).all()
    )
    return [loyalty_transaction_out(transaction) for transaction in transactions]


def add_loyalty_transaction(
    db: Session,
    pharmacy_id: UUID,
    user: User,
    customer_id: UUID,
    data: LoyaltyTransactionCreateRequest,
) -> tuple[Customer, LoyaltyTransaction]:
    """Append one audited points change and update the customer's balance."""

    customer = db.scalar(
        select(Customer)
        .where(
            Customer.id == customer_id,
            Customer.pharmacy_id == pharmacy_id,
        )
        .with_for_update()
    )
    if customer is None:
        raise CustomerNotFoundError
    if customer.is_archived:
        raise ArchivedCustomerError

    new_points = customer.loyalty_points + data.points_delta
    if new_points < 0:
        raise InsufficientLoyaltyPointsError
    if new_points > MAX_LOYALTY_POINTS:
        raise LoyaltyLimitError

    transaction = LoyaltyTransaction(
        pharmacy_id=pharmacy_id,
        customer_id=customer.id,
        performed_by_user_id=user.id,
        transaction_type=data.transaction_type,
        points_delta=data.points_delta,
        points_after=new_points,
        note=data.note,
        performed_by=user,
    )
    customer.loyalty_points = new_points
    db.add(transaction)
    db.commit()
    db.refresh(customer)
    db.refresh(transaction)
    return customer, transaction


def customer_loyalty_out(
    customer: Customer,
    transaction: LoyaltyTransaction,
) -> tuple[CustomerOut, LoyaltyTransactionOut]:
    return CustomerOut.model_validate(customer), loyalty_transaction_out(transaction)
