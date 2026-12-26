"""Inventory constants shared by validation, services, and database checks."""

# Maximum quantity allowed in one batch or one stock operation. This keeps
# quantities safely inside PostgreSQL INTEGER and prevents accidental entries.
MAX_STOCK_QUANTITY = 1_000_000

# Batches expiring within this many days (including today) are "near expiry".
NEAR_EXPIRY_DAYS = 90
