"""SQLAlchemy database models.

Importing this package registers every model on Base.metadata, which Alembic
uses when generating migrations.
"""

from app.models.inventory import InventoryBatch, MovementType, StockMovement
from app.models.pharmacy import Pharmacy
from app.models.product import Product
from app.models.user import User, UserRole
from app.models.user_session import UserSession

__all__ = [
    "InventoryBatch",
    "MovementType",
    "Pharmacy",
    "Product",
    "StockMovement",
    "User",
    "UserRole",
    "UserSession",
]
