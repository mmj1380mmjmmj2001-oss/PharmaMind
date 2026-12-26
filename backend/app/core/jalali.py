"""Jalali (Persian) calendar helpers used in Excel reports and exports.

The conversion algorithm is the same jalaali-js algorithm used by the
frontend (`src/lib/format.ts`), so dates shown in the browser and dates in
exported workbooks always agree.
"""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

TEHRAN_TZ = ZoneInfo("Asia/Tehran")

_PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
_LATIN_DIGITS = "0123456789"
_DIGIT_TRANSLATION = str.maketrans(_LATIN_DIGITS, _PERSIAN_DIGITS)

JALALI_MONTHS = (
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
)

_JALALI_BREAKS = (
    -61,
    9,
    38,
    199,
    426,
    686,
    756,
    818,
    1111,
    1181,
    1210,
    1635,
    2060,
    2097,
    2192,
    2262,
    2324,
    2394,
    2456,
    3178,
)


def to_persian_digits(value: str | int) -> str:
    """Convert Latin digits in a string or number to Persian digits."""

    return str(value).translate(_DIGIT_TRANSLATION)


def format_persian_number(value: int) -> str:
    """Format an integer with Persian digits and thousands separators."""

    return to_persian_digits(f"{value:,}").replace(",", "٬")


def _divide(a: int, b: int) -> int:
    """Integer division truncated toward zero, matching JavaScript Math.trunc."""

    quotient = abs(a) // abs(b)
    return quotient if (a >= 0) == (b >= 0) else -quotient


def _modulo(a: int, b: int) -> int:
    return a - _divide(a, b) * b


def _jalali_year_info(jy: int, *, without_leap: bool) -> tuple[int, int, int]:
    """Return (leap, gregorian_year, march_day) for a Jalali year."""

    break_count = len(_JALALI_BREAKS)
    gy = jy + 621
    leap_j = -14
    jp = _JALALI_BREAKS[0]
    jump = 0
    leap = -1

    if jy < jp or jy >= _JALALI_BREAKS[break_count - 1]:
        raise ValueError(f"Invalid Jalali year {jy}")

    for index in range(1, break_count):
        jm = _JALALI_BREAKS[index]
        jump = jm - jp
        if jy < jm:
            break
        leap_j = leap_j + _divide(jump, 33) * 8 + _divide(_modulo(jump, 33), 4)
        jp = jm

    n = jy - jp
    leap_j = leap_j + _divide(n, 33) * 8 + _divide(_modulo(n, 33) + 3, 4)
    if _modulo(jump, 33) == 4 and jump - n == 4:
        leap_j += 1

    leap_g = _divide(gy, 4) - _divide((_divide(gy, 100) + 1) * 3, 4) - 150
    march = 20 + leap_j - leap_g

    if not without_leap:
        if jump - n < 6:
            n = n - jump + _divide(jump + 4, 33) * 33
        leap = _modulo(_modulo(n + 1, 33) - 1, 4)
        if leap == -1:
            leap = 4

    return leap, gy, march


def _gregorian_to_day_number(gy: int, gm: int, gd: int) -> int:
    day = (
        _divide((gy + _divide(gm - 8, 6) + 100100) * 1461, 4)
        + _divide(153 * _modulo(gm + 9, 12) + 2, 5)
        + gd
        - 34840408
    )
    day = day - _divide(_divide(gy + 100100 + _divide(gm - 8, 6), 100) * 3, 4) + 752
    return day


def _day_number_to_gregorian(jdn: int) -> tuple[int, int, int]:
    j = 4 * jdn + 139361631
    j = j + _divide(_divide(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
    i = _divide(_modulo(j, 1461), 4) * 5 + 308
    gd = _divide(_modulo(i, 153), 5) + 1
    gm = _modulo(_divide(i, 153), 12) + 1
    gy = _divide(j, 1461) - 100100 + _divide(8 - gm, 6)
    return gy, gm, gd


def _jalali_to_day_number(jy: int, jm: int, jd: int) -> int:
    _, gy, march = _jalali_year_info(jy, without_leap=True)
    return (
        _gregorian_to_day_number(gy, 3, march)
        + (jm - 1) * 31
        - _divide(jm, 7) * (jm - 7)
        + jd
        - 1
    )


def gregorian_to_jalali(value: date) -> tuple[int, int, int]:
    """Convert a Gregorian calendar date to (Jalali year, month, day)."""

    jdn = _gregorian_to_day_number(value.year, value.month, value.day)
    gy = _day_number_to_gregorian(jdn)[0]
    jy = gy - 621
    leap, _, march = _jalali_year_info(jy, without_leap=False)
    jdn1f = _gregorian_to_day_number(gy, 3, march)
    k = jdn - jdn1f

    if k >= 0:
        if k <= 185:
            return jy, 1 + _divide(k, 31), _modulo(k, 31) + 1
        k -= 186
    else:
        jy -= 1
        k += 179
        if leap == 1:
            k += 1

    return jy, 7 + _divide(k, 30), _modulo(k, 30) + 1


def jalali_to_gregorian(jy: int, jm: int, jd: int) -> date:
    """Convert a Jalali calendar date to a Gregorian calendar date."""

    if jm < 1 or jm > 12 or jd < 1:
        raise ValueError("Invalid Jalali date")
    _, gy, march = _jalali_year_info(jy, without_leap=True)
    if jm <= 6:
        month_days = 31
    elif jm <= 11:
        month_days = 30
    else:
        month_days = 30 if _jalali_year_info(jy, without_leap=False)[0] == 0 else 29
    if jd > month_days:
        raise ValueError("Invalid Jalali date")
    jdn = _jalali_to_day_number(jy, jm, jd)
    return date(*_day_number_to_gregorian(jdn))


def format_jalali_date(value: date) -> str:
    """Format a Gregorian date as a Jalali date such as ۵ دی ۱۴۰۵."""

    jy, jm, jd = gregorian_to_jalali(value)
    return f"{to_persian_digits(jd)} {JALALI_MONTHS[jm - 1]} {to_persian_digits(jy)}"


def format_jalali_datetime(value: datetime) -> str:
    """Format a timestamp in Tehran time as a Jalali date and time."""

    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    local = value.astimezone(TEHRAN_TZ)
    time_text = f"{local.hour:02d}:{local.minute:02d}"
    return f"{format_jalali_date(local.date())}، {to_persian_digits(time_text)}"
