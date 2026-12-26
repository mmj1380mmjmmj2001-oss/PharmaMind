"""Excel (.xlsx) workbook builders for reports and the product import template.

Workbooks are right-to-left, carry Persian headers, use Jalali date text in
Tehran time, and store quantities/prices as real numbers so Excel can sum and
filter them. Prices are converted from IRR to toman for display consistency
with the interface.
"""

from datetime import date
from io import BytesIO
from typing import Any, Sequence

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

from app.core.jalali import format_jalali_date, format_jalali_datetime
from app.core.reports import PRODUCT_IMPORT_COLUMNS
from app.models import InventoryBatch
from app.schemas.reports import InventoryValuationReportOut, StockMovementReportOut
from app.services import inventory_service

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

_HEADER_FILL = PatternFill("solid", fgColor="065F46")
_HEADER_FONT = Font(name="Tahoma", bold=True, color="FFFFFF", size=10)
_BODY_FONT = Font(name="Tahoma", size=10)
_HEADER_ALIGNMENT = Alignment(horizontal="center", vertical="center", wrap_text=True)
_BODY_ALIGNMENT = Alignment(vertical="top", wrap_text=True)

_EXPIRY_STATUS_LABELS = {
    "valid": "معتبر",
    "expiring_soon": "نزدیک انقضا",
    "expired": "منقضی",
}
_MOVEMENT_LABELS = {
    "receipt": "دریافت",
    "count": "شمارش",
    "adjustment": "اصلاح",
}
_ROLE_LABELS = {
    "super_admin": "مدیر سامانه",
    "owner": "مالک داروخانه",
    "manager": "مدیر داروخانه",
    "employee": "کارمند داروخانه",
    "company_representative": "نماینده شرکت",
    "distributor": "پخش‌کننده",
}


def _enum_value(value: Any) -> str:
    return getattr(value, "value", value)


def _irr_to_toman(irr: int) -> int:
    """Mirror the interface's whole-toman display of stored IRR amounts."""

    return irr // 10


def _set_cell_value(cell: Any, value: Any) -> None:
    """Write a value, always storing strings as plain text (never formulas)."""

    if value is None:
        cell.value = None
    elif isinstance(value, str):
        cell.value = value
        # openpyxl treats strings starting with "=" as formulas; force a
        # literal string so user-entered names/notes cannot become formulas.
        cell.data_type = "s"
    elif isinstance(value, bool):
        cell.value = "بله" if value else "خیر"
        cell.data_type = "s"
    else:
        cell.value = value


def _write_table(
    worksheet: Worksheet,
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    widths: Sequence[int],
    *,
    auto_filter: bool = True,
) -> None:
    worksheet.sheet_view.rightToLeft = True
    worksheet.freeze_panes = "A2"
    worksheet.row_dimensions[1].height = 26

    for column_index, header in enumerate(headers, start=1):
        cell = worksheet.cell(row=1, column=column_index)
        _set_cell_value(cell, header)
        cell.font = _HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.alignment = _HEADER_ALIGNMENT

    for row_index, row in enumerate(rows, start=2):
        for column_index, value in enumerate(row, start=1):
            cell = worksheet.cell(row=row_index, column=column_index)
            _set_cell_value(cell, value)
            cell.font = _BODY_FONT
            cell.alignment = _BODY_ALIGNMENT
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                cell.number_format = "#,##0"

    for column_index, width in enumerate(widths, start=1):
        worksheet.column_dimensions[get_column_letter(column_index)].width = width

    if auto_filter and rows:
        last_column = get_column_letter(len(headers))
        worksheet.auto_filter.ref = f"A1:{last_column}{len(rows) + 1}"


def _new_workbook(title: str) -> tuple[Workbook, Worksheet]:
    workbook = Workbook()
    workbook.properties.creator = "PharmaMind AI"
    workbook.properties.title = title
    worksheet = workbook.active
    return workbook, worksheet


def _save(workbook: Workbook) -> bytes:
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def build_valuation_workbook(report: InventoryValuationReportOut) -> bytes:
    """Workbook with per-product valuation rows and a summary sheet."""

    workbook, worksheet = _new_workbook("گزارش ارزش موجودی")
    worksheet.title = "ارزش موجودی"

    headers = [
        "نام محصول",
        "نام ژنریک",
        "واحد",
        "وضعیت محصول",
        "قیمت خرید (تومان)",
        "موجودی کل",
        "موجودی قابل فروش",
        "موجودی منقضی",
        "موجودی نزدیک انقضا",
        "ارزش موجودی (تومان)",
    ]
    rows = [
        [
            row.product_name,
            row.product_generic_name or "",
            row.product_unit,
            "بایگانی‌شده" if row.product_is_archived else "فعال",
            _irr_to_toman(row.purchase_price_irr)
            if row.purchase_price_irr is not None
            else "ثبت نشده",
            row.total_quantity,
            row.sellable_quantity,
            row.expired_quantity,
            row.near_expiry_quantity,
            _irr_to_toman(row.inventory_value_irr)
            if row.inventory_value_irr is not None
            else "ثبت نشده",
        ]
        for row in report.rows
    ]
    _write_table(
        worksheet,
        headers,
        rows,
        [28, 22, 10, 14, 22, 14, 16, 14, 18, 22],
    )

    summary = workbook.create_sheet("خلاصه")
    summary_rows: list[list[Any]] = [
        ["تاریخ گزارش", format_jalali_date(report.generated_for_date)],
        ["بازه نزدیک انقضا (روز)", report.near_expiry_days],
        ["تعداد محصولات دارای موجودی", report.totals.product_count],
        ["موجودی کل", report.totals.total_quantity],
        ["موجودی قابل فروش", report.totals.sellable_quantity],
        ["موجودی منقضی", report.totals.expired_quantity],
        ["موجودی نزدیک انقضا", report.totals.near_expiry_quantity],
        ["ارزش موجودی (تومان)", _irr_to_toman(report.totals.inventory_value_irr)],
        ["محصولات بدون قیمت خرید", report.totals.unpriced_products],
        [
            "یادداشت",
            "ارزش موجودی بر اساس قیمت خرید و موجودی کل (شامل بچ‌های منقضی) محاسبه می‌شود.",
        ],
    ]
    _write_table(summary, ["شاخص", "مقدار"], summary_rows, [38, 70], auto_filter=False)
    return _save(workbook)


def build_batches_workbook(
    batches: Sequence[InventoryBatch],
    today: date,
) -> bytes:
    """Workbook listing stock batches with Jalali expiry dates."""

    workbook, worksheet = _new_workbook("گزارش بچ‌های موجودی")
    worksheet.title = "بچ‌های موجودی"
    headers = [
        "نام محصول",
        "نام ژنریک",
        "شماره بچ",
        "تاریخ انقضا (شمسی)",
        "وضعیت انقضا",
        "روز تا انقضا",
        "موجودی",
        "واحد",
        "بارکد",
        "مکان قفسه",
        "وضعیت محصول",
    ]
    rows = []
    for batch in batches:
        product = batch.product
        status = inventory_service.expiry_status(batch.expiry_date, today)
        rows.append(
            [
                product.name,
                product.generic_name or "",
                batch.batch_number,
                format_jalali_date(batch.expiry_date),
                _EXPIRY_STATUS_LABELS[status],
                (batch.expiry_date - today).days,
                batch.quantity_on_hand,
                product.unit,
                product.barcode or "",
                product.shelf_location or "",
                "بایگانی‌شده" if product.is_archived else "فعال",
            ]
        )
    _write_table(
        worksheet,
        headers,
        rows,
        [28, 22, 18, 20, 14, 14, 12, 10, 22, 18, 14],
    )
    return _save(workbook)


def build_movements_workbook(report: StockMovementReportOut) -> bytes:
    """Workbook with movement ledger rows and range totals."""

    workbook, worksheet = _new_workbook("گزارش حرکات انبار")
    worksheet.title = "حرکات انبار"
    headers = [
        "تاریخ و ساعت (شمسی)",
        "نوع حرکت",
        "نام محصول",
        "شماره بچ",
        "تاریخ انقضا (شمسی)",
        "تغییر موجودی",
        "موجودی پس از حرکت",
        "نام کاربر",
        "نقش کاربر",
        "توضیح",
    ]
    rows = [
        [
            format_jalali_datetime(row.created_at),
            _MOVEMENT_LABELS[_enum_value(row.movement_type)],
            row.product_name,
            row.batch_number,
            format_jalali_date(row.expiry_date),
            row.quantity_delta,
            row.quantity_after,
            row.performed_by_name,
            _ROLE_LABELS[_enum_value(row.performed_by_role)],
            row.note or "",
        ]
        for row in report.rows
    ]
    _write_table(
        worksheet,
        headers,
        rows,
        [24, 12, 28, 18, 20, 14, 18, 22, 18, 36],
    )

    summary = workbook.create_sheet("خلاصه")
    summary_rows: list[list[Any]] = [
        ["از تاریخ", format_jalali_date(report.from_date)],
        ["تا تاریخ", format_jalali_date(report.to_date)],
        ["تعداد حرکات", report.summary.movement_count],
        ["مجموع دریافت", report.summary.receipt_quantity],
        ["خالص شمارش", report.summary.count_net_delta],
        ["خالص اصلاح", report.summary.adjustment_net_delta],
        ["خالص تغییر موجودی", report.summary.net_delta],
    ]
    _write_table(summary, ["شاخص", "مقدار"], summary_rows, [34, 34], auto_filter=False)
    return _save(workbook)


def build_product_template() -> bytes:
    """Empty product-import workbook with the expected headers and a guide."""

    workbook, worksheet = _new_workbook("قالب ورود محصولات")
    worksheet.title = "محصولات"
    headers = [header for header, _ in PRODUCT_IMPORT_COLUMNS]
    _write_table(
        worksheet,
        headers,
        [],
        [28, 22, 22, 16, 24, 20, 12, 18, 24, 24, 16],
        auto_filter=False,
    )

    guide = workbook.create_sheet("راهنما")
    guide_rows: list[list[Any]] = [
        ["نام محصول", "الزامی؛ متن بین ۲ تا ۲۰۰ نویسه."],
        ["نام ژنریک", "اختیاری؛ حداکثر ۲۰۰ نویسه."],
        [
            "بارکد",
            "اختیاری؛ ۴ تا ۶۴ رقم (ارقام فارسی یا انگلیسی)؛ فاصله و خط تیره حذف می‌شود و بارکد تکراری در داروخانه پذیرفته نیست.",
        ],
        ["دسته‌بندی", "اختیاری؛ حداکثر ۱۰۰ نویسه."],
        ["شرکت سازنده", "اختیاری؛ حداکثر ۱۵۰ نویسه."],
        ["بسته‌بندی", "اختیاری؛ حداکثر ۱۰۰ نویسه."],
        ["واحد", "اختیاری؛ حداکثر ۳۰ نویسه؛ پیش‌فرض «عدد»."],
        ["مکان قفسه", "اختیاری؛ حداکثر ۱۰۰ نویسه."],
        [
            "قیمت خرید (تومان)",
            "اختیاری؛ عدد صحیح غیرمنفی به تومان؛ هنگام ذخیره به ریال (×۱۰) تبدیل می‌شود.",
        ],
        [
            "قیمت فروش (تومان)",
            "اختیاری؛ عدد صحیح غیرمنفی به تومان؛ هنگام ذخیره به ریال (×۱۰) تبدیل می‌شود.",
        ],
        ["نقطه سفارش", "اختیاری؛ عدد صحیح بین ۰ تا ۱٬۰۰۰٬۰۰۰؛ پیش‌فرض ۰."],
        ["قواعد ورود", "فقط فایل xlsx تا حجم ۲ مگابایت و حداکثر ۵۰۰ محصول."],
        [
            "قواعد ورود",
            "همه ردیف‌ها باید معتبر باشند؛ اگر حتی یک ردیف خطا داشته باشد هیچ محصولی ثبت نمی‌شود.",
        ],
        [
            "قواعد ورود",
            "ردیف اول سرستون‌ها است و نباید تغییر کند؛ هر ردیف بعدی یک محصول جدید است. محصولات موجود ویرایش نمی‌شوند.",
        ],
    ]
    _write_table(guide, ["ستون / موضوع", "توضیح"], guide_rows, [28, 100], auto_filter=False)
    return _save(workbook)
