"""Small text-normalization helpers shared by product validation and search."""

import re

_DIGIT_TRANSLATION = str.maketrans(
    "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩",
    "01234567890123456789",
)

_BARCODE_SEPARATORS = re.compile(r"[\s\-]")
_BARCODE_PATTERN = re.compile(r"^\d{4,64}$")


def normalize_digits(value: str) -> str:
    """Convert Persian and Arabic-Indic digits to Latin digits."""

    return value.translate(_DIGIT_TRANSLATION)


def normalize_barcode(value: str) -> str:
    """Return a digits-only barcode or raise ValueError with a Persian message."""

    normalized = _BARCODE_SEPARATORS.sub("", normalize_digits(value))
    if not _BARCODE_PATTERN.fullmatch(normalized):
        raise ValueError("بارکد باید بین ۴ تا ۶۴ رقم باشد.")
    return normalized
