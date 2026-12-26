"""Shared limits and column definitions for reports, exports, and imports."""

# A movement report may cover at most one full year (366 calendar days).
MAX_REPORT_RANGE_DAYS = 366

# When dates are omitted, the movement report covers the last 30 days.
DEFAULT_REPORT_RANGE_DAYS = 30

# Excel product import safeguards.
MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024
MAX_IMPORT_UNCOMPRESSED_BYTES = 20 * 1024 * 1024
MAX_IMPORT_ARCHIVE_ENTRIES = 500
MAX_IMPORT_PRODUCTS = 500
MAX_IMPORT_ERRORS = 20

# Product import accepts prices in toman; stored prices are IRR (toman * 10).
MAX_TOMAN_PRICE = 100_000_000_000_000
MAX_REORDER_POINT = 1_000_000

# (workbook header, internal field key). Headers are matched after trimming
# and normalizing Arabic/Persian letter variants, in any column order.
PRODUCT_IMPORT_COLUMNS: tuple[tuple[str, str], ...] = (
    ("نام محصول", "name"),
    ("نام ژنریک", "generic_name"),
    ("بارکد", "barcode"),
    ("دسته‌بندی", "category"),
    ("شرکت سازنده", "company"),
    ("بسته‌بندی", "packaging"),
    ("واحد", "unit"),
    ("مکان قفسه", "shelf_location"),
    ("قیمت خرید (تومان)", "purchase_price_toman"),
    ("قیمت فروش (تومان)", "selling_price_toman"),
    ("نقطه سفارش", "reorder_point"),
)
