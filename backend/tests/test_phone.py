"""Tests for Iranian mobile normalization."""

import pytest

from app.core.phone import normalize_iranian_mobile


@pytest.mark.parametrize(
    ("raw_value", "expected"),
    [
        ("09123456789", "09123456789"),
        ("۰۹۱۲۳۴۵۶۷۸۹", "09123456789"),
        ("٠٩١٢٣٤٥٦٧٨٩", "09123456789"),
        ("+98 912 345 6789", "09123456789"),
        ("0098-912-345-6789", "09123456789"),
        ("989123456789", "09123456789"),
        ("9123456789", "09123456789"),
    ],
)
def test_normalize_iranian_mobile_accepts_common_formats(raw_value: str, expected: str) -> None:
    assert normalize_iranian_mobile(raw_value) == expected


@pytest.mark.parametrize(
    "raw_value",
    ["", "12345", "08123456789", "0912345678", "091234567890", "0912abc6789"],
)
def test_normalize_iranian_mobile_rejects_invalid_numbers(raw_value: str) -> None:
    with pytest.raises(ValueError):
        normalize_iranian_mobile(raw_value)
