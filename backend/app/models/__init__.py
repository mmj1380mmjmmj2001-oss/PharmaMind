"""SQLAlchemy database models.

Importing this package registers every model on Base.metadata, which Alembic
uses when generating migrations.
"""

from app.models.customer import Customer, LoyaltyTransaction, LoyaltyTransactionType
from app.models.integration import IntegrationApiKey
from app.models.inventory import InventoryBatch, MovementType, StockMovement
from app.models.marketplace import (
    InquiryStatus,
    ListingStatus,
    MarketplaceInquiry,
    MarketplaceListing,
)
from app.models.pharmacy import Pharmacy
from app.models.product import Product
from app.models.rate_limit import RateLimitBucket
from app.models.supplier import Supplier
from app.models.user import User, UserRole
from app.models.user_session import UserSession

__all__ = [
    "Customer",
    "InquiryStatus",
    "IntegrationApiKey",
    "InventoryBatch",
    "ListingStatus",
    "LoyaltyTransaction",
    "LoyaltyTransactionType",
    "MarketplaceInquiry",
    "MarketplaceListing",
    "MovementType",
    "Pharmacy",
    "Product",
    "RateLimitBucket",
    "StockMovement",
    "Supplier",
    "User",
    "UserRole",
    "UserSession",
]
