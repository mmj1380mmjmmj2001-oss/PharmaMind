"""Iranian mobile number normalization.

Users may type Persian digits, English digits, spaces, dashes, or country-code
prefixes. The application stores one canonical format: 09xxxxxxxxx.
"""

import re

_DIGIT_TRANSLATION = str.maketrans(
    "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩",
    "01234567890123456789",
)

_IRANIAN_MOBILE_PATTERN = re.compile(r"^09\d{9}$")


def normalize_iranian_mobile(value: str) -> str:
    """Return the canonical 09xxxxxxxxx form or raise ValueError."""

    normalized = value.translate(_DIGIT_TRANSLATION)
    normalized = re.sub(r"[\s\-()]", "", normalized)

    if normalized.startswith("+98"):
        normalized = "0" + normalized[3:]
    elif normalized.startswith("0098"):
        normalized = "0" + normalized[4:]
    elif normalized.startswith("98") and len(normalized) == 12:
        normalized = "0" + normalized[2:]
    elif normalized.startswith("9") and len(normalized) == 10:
        normalized = "0" + normalized

    if not _IRANIAN_MOBILE_PATTERN.fullmatch(normalized):
        raise ValueError("شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.")

    return normalized
