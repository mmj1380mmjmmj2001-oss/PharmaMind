"""Shared limits for M6 growth features (suppliers, loyalty, marketplace, analysis)."""

# Loyalty point balances and single-transaction changes.
MAX_LOYALTY_POINTS = 10_000_000

# Marketplace listing fields.
MAX_MARKETPLACE_PRICE_IRR = 10**15
MAX_MARKETPLACE_QUANTITY = 1_000_000

# Deterministic inventory analysis window.
ANALYSIS_MIN_WINDOW_DAYS = 7
ANALYSIS_MAX_WINDOW_DAYS = 180
ANALYSIS_DEFAULT_WINDOW_DAYS = 30

# External read-only integration keys.
API_KEY_TOKEN_PREFIX = "pmk_"
API_KEY_PREFIX_DISPLAY_LENGTH = 12
MAX_ACTIVE_API_KEYS_PER_PHARMACY = 10
API_KEY_SCOPES: tuple[str, ...] = ("alerts:read", "analysis:read")
