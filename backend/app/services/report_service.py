"""Business rules for alerts, inventory reports, and validated product import.

Every query filters by the `pharmacy_id` supplied by the authenticated session.
Import validation happens before any row is written; either every valid row is
created in one transaction or nothing is imported.
"""

import math
import re
import zipfile
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from io import BytesIO
from uuid import UUID

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, contains_eager, joinedload

from app.core.inventory import NEAR_EXPIRY_DAYS
from app.core.jalali import format_persian_number
from app.core.reports import (
    DEFAULT_REPORT_RANGE_DAYS,
    MAX_IMPORT_ARCHIVE_ENTRIES,
    MAX_IMPORT_ERRORS,
    MAX_IMPORT_FILE_BYTES,
    MAX_IMPORT_PRODUCTS,
    MAX_IMPORT_UNCOMPRESSED_BYTES,
    MAX_REORDER_POINT,
    MAX_REPORT_RANGE_DAYS,
    MAX_TOMAN_PRICE,
    PRODUCT_IMPORT_COLUMNS,
)
from app.core.text import normalize_barcode, normalize_digits
from app.models import InventoryBatch, MovementType, Product, StockMovement
from app.schemas.products import ProductCreateRequest
from app.schemas.reports import (
    BatchAlertOut,
    InventoryAlertsOut,
    InventoryValuationReportOut,
    LowStockAlertOut,
    MovementReportSummaryOut,
    StockMovementReportOut,
    ValuationRowOut,
    ValuationTotalsOut,
)
from app.services.inventory_service import TEHRAN_TZ, movement_out, today_in_tehran
from app.services.product_service import DuplicateBarcodeError


class ReportServiceError(Exception):
    """Base class for expected reporting and import failures."""


class InvalidReportRangeError(ReportServiceError):
    """The requested start date is after the end date."""


class ReportRangeTooLargeError(ReportServiceError):
    """The requested date range is longer than the supported window."""


class ProductImportError(ReportServiceError):
    """Base class for expected Excel product import failures."""


class ImportFileTypeError(ProductImportError):
    """The uploaded file does not have the .xlsx extension."""


class ImportFileEmptyError(ProductImportError):
    """The uploaded file is empty."""


class ImportFileTooLargeError(ProductImportError):
    """The uploaded file exceeds the size limit."""


class ImportFileInvalidError(ProductImportError):
    """The uploaded file is not a readable Excel workbook."""


class ImportTemplateMismatchError(ProductImportError):
    """The workbook's header row does not match the import template."""


class ImportNoRowsError(ProductImportError):
    """The workbook contains only headers and no product rows."""


class ImportRowLimitError(ProductImportError):
    """The workbook contains more rows than the import limit."""


class ImportValidationError(ProductImportError):
    """One or more rows failed validation; no products were imported."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _batch_alert(batch: InventoryBatch, days_until_expiry: int) -> BatchAlertOut:
    product = batch.product
    return BatchAlertOut(
        batch_id=batch.id,
        product_id=batch.product_id,
        product_name=product.name,
        product_generic_name=product.generic_name,
        product_unit=product.unit,
        product_is_archived=product.is_archived,
        batch_number=batch.batch_number,
        expiry_date=batch.expiry_date,
        quantity_on_hand=batch.quantity_on_hand,
        days_until_expiry=days_until_expiry,
    )


def inventory_alerts(db: Session, pharmacy_id: UUID) -> InventoryAlertsOut:
    """Return low-stock, expired, and near-expiry alerts for one pharmacy."""

    today = today_in_tehran()
    near_limit = today + timedelta(days=NEAR_EXPIRY_DAYS)

    batches = list(
        db.scalars(
            select(InventoryBatch)
            .join(InventoryBatch.product)
            .options(contains_eager(InventoryBatch.product))
            .where(
                InventoryBatch.pharmacy_id == pharmacy_id,
                InventoryBatch.quantity_on_hand > 0,
            )
        ).all()
    )

    sellable_by_product: dict[UUID, int] = defaultdict(int)
    expired_alerts: list[BatchAlertOut] = []
    near_expiry_alerts: list[BatchAlertOut] = []

    for batch in batches:
        days_left = (batch.expiry_date - today).days
        if days_left < 0:
            expired_alerts.append(_batch_alert(batch, days_left))
            continue
        sellable_by_product[batch.product_id] += batch.quantity_on_hand
        if batch.expiry_date <= near_limit:
            near_expiry_alerts.append(_batch_alert(batch, days_left))

    active_products = list(
        db.scalars(
            select(Product).where(
                Product.pharmacy_id == pharmacy_id,
                Product.is_archived.is_(False),
            )
        ).all()
    )
    low_stock_alerts = []
    for product in active_products:
        sellable_quantity = sellable_by_product.get(product.id, 0)
        if sellable_quantity < product.reorder_point:
            low_stock_alerts.append(
                LowStockAlertOut(
                    product_id=product.id,
                    product_name=product.name,
                    product_generic_name=product.generic_name,
                    product_unit=product.unit,
                    sellable_quantity=sellable_quantity,
                    reorder_point=product.reorder_point,
                    shortage=product.reorder_point - sellable_quantity,
                )
            )

    low_stock_alerts.sort(
        key=lambda alert: (
            -alert.shortage,
            alert.product_name,
            str(alert.product_id),
        )
    )
    expired_alerts.sort(
        key=lambda alert: (
            alert.expiry_date,
            alert.product_name,
            alert.batch_number,
            str(alert.batch_id),
        )
    )
    near_expiry_alerts.sort(
        key=lambda alert: (
            alert.expiry_date,
            alert.product_name,
            alert.batch_number,
            str(alert.batch_id),
        )
    )

    return InventoryAlertsOut(
        generated_for_date=today,
        near_expiry_days=NEAR_EXPIRY_DAYS,
        low_stock=low_stock_alerts,
        expired=expired_alerts,
        near_expiry=near_expiry_alerts,
    )


def valuation_report(db: Session, pharmacy_id: UUID) -> InventoryValuationReportOut:
    """Group all in-stock batches by product with quantities and value."""

    today = today_in_tehran()
    near_limit = today + timedelta(days=NEAR_EXPIRY_DAYS)

    batches = list(
        db.scalars(
            select(InventoryBatch)
            .join(InventoryBatch.product)
            .options(contains_eager(InventoryBatch.product))
            .where(
                InventoryBatch.pharmacy_id == pharmacy_id,
                InventoryBatch.quantity_on_hand > 0,
            )
        ).all()
    )

    products: dict[UUID, Product] = {}
    quantities: dict[UUID, dict[str, int]] = {}
    for batch in batches:
        product = batch.product
        products[product.id] = product
        entry = quantities.setdefault(product.id, {"total": 0, "expired": 0, "near": 0})
        quantity = batch.quantity_on_hand
        entry["total"] += quantity
        if batch.expiry_date < today:
            entry["expired"] += quantity
        elif batch.expiry_date <= near_limit:
            entry["near"] += quantity

    rows: list[ValuationRowOut] = []
    for product in sorted(products.values(), key=lambda item: (item.name, str(item.id))):
        entry = quantities[product.id]
        sellable_quantity = entry["total"] - entry["expired"]
        price = product.purchase_price_irr
        rows.append(
            ValuationRowOut(
                product_id=product.id,
                product_name=product.name,
                product_generic_name=product.generic_name,
                product_unit=product.unit,
                product_is_archived=product.is_archived,
                purchase_price_irr=price,
                total_quantity=entry["total"],
                sellable_quantity=sellable_quantity,
                expired_quantity=entry["expired"],
                near_expiry_quantity=entry["near"],
                inventory_value_irr=price * entry["total"] if price is not None else None,
            )
        )

    totals = ValuationTotalsOut(
        product_count=len(rows),
        total_quantity=sum(row.total_quantity for row in rows),
        sellable_quantity=sum(row.sellable_quantity for row in rows),
        expired_quantity=sum(row.expired_quantity for row in rows),
        near_expiry_quantity=sum(row.near_expiry_quantity for row in rows),
        inventory_value_irr=sum(
            row.inventory_value_irr
            for row in rows
            if row.inventory_value_irr is not None
        ),
        unpriced_products=sum(
            1 for row in rows if row.purchase_price_irr is None
        ),
    )
    return InventoryValuationReportOut(
        generated_for_date=today,
        near_expiry_days=NEAR_EXPIRY_DAYS,
        rows=rows,
        totals=totals,
    )


def resolve_movement_range(
    from_date: date | None,
    to_date: date | None,
    *,
    today: date | None = None,
) -> tuple[date, date]:
    """Resolve optional report dates against Tehran's calendar date."""

    current_day = today or today_in_tehran()
    end = to_date or current_day
    start = from_date or (end - timedelta(days=DEFAULT_REPORT_RANGE_DAYS - 1))
    if start > end:
        raise InvalidReportRangeError
    if (end - start).days + 1 > MAX_REPORT_RANGE_DAYS:
        raise ReportRangeTooLargeError
    return start, end


def tehran_day_bounds(start: date, end: date) -> tuple[datetime, datetime]:
    """Return the UTC half-open interval covering Tehran dates start..end."""

    start_at = datetime.combine(start, time.min, tzinfo=TEHRAN_TZ).astimezone(UTC)
    end_at = datetime.combine(end + timedelta(days=1), time.min, tzinfo=TEHRAN_TZ).astimezone(
        UTC
    )
    return start_at, end_at


def movement_report(
    db: Session,
    pharmacy_id: UUID,
    *,
    from_date: date | None = None,
    to_date: date | None = None,
) -> StockMovementReportOut:
    """Return movement ledger rows and net totals for a Tehran date range."""

    start, end = resolve_movement_range(from_date, to_date)
    start_at, end_at = tehran_day_bounds(start, end)

    movements = list(
        db.scalars(
            select(StockMovement)
            .options(
                joinedload(StockMovement.product),
                joinedload(StockMovement.batch),
                joinedload(StockMovement.performed_by),
            )
            .where(
                StockMovement.pharmacy_id == pharmacy_id,
                StockMovement.created_at >= start_at,
                StockMovement.created_at < end_at,
            )
            .order_by(
                StockMovement.created_at.desc(),
                StockMovement.id.desc(),
            )
        ).all()
    )
    rows = [movement_out(movement) for movement in movements]
    summary = MovementReportSummaryOut(
        movement_count=len(rows),
        receipt_quantity=sum(
            row.quantity_delta
            for row in rows
            if row.movement_type == MovementType.RECEIPT
        ),
        count_net_delta=sum(
            row.quantity_delta for row in rows if row.movement_type == MovementType.COUNT
        ),
        adjustment_net_delta=sum(
            row.quantity_delta
            for row in rows
            if row.movement_type == MovementType.ADJUSTMENT
        ),
        net_delta=sum(row.quantity_delta for row in rows),
    )
    return StockMovementReportOut(
        from_date=start,
        to_date=end,
        rows=rows,
        summary=summary,
    )


# ---------------------------------------------------------------------------
# Validated Excel product import
# ---------------------------------------------------------------------------


def _cell_is_blank(value: object) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _row_is_blank(row: tuple[object, ...] | list[object]) -> bool:
    return all(_cell_is_blank(value) for value in row)


def _normalize_header(value: str) -> str:
    normalized = value.replace("ي", "ی").replace("ك", "ک").replace("\u200c", " ")
    return " ".join(normalized.split())


def _validate_xlsx_archive(content: bytes) -> None:
    """Reject unreadable or compression-bomb workbooks before XML parsing."""

    try:
        with zipfile.ZipFile(BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > MAX_IMPORT_ARCHIVE_ENTRIES:
                raise ImportFileInvalidError
            total_size = 0
            for entry in entries:
                total_size += entry.file_size
                if total_size > MAX_IMPORT_UNCOMPRESSED_BYTES:
                    raise ImportFileInvalidError
    except ImportFileInvalidError:
        raise
    except Exception:
        raise ImportFileInvalidError from None


def _read_import_rows(content: bytes) -> list[tuple[int, dict[str, object]]]:
    """Read and structurally validate rows from an uploaded workbook."""

    _validate_xlsx_archive(content)
    try:
        workbook = load_workbook(BytesIO(content), read_only=True, data_only=True)
    except Exception:
        raise ImportFileInvalidError from None

    try:
        if not workbook.worksheets:
            raise ImportFileInvalidError
        sheet = next(
            (
                worksheet
                for worksheet in workbook.worksheets
                if worksheet.title.strip() == "محصولات"
            ),
            workbook.worksheets[0],
        )
        row_iterator = sheet.iter_rows(values_only=True)
        try:
            header_row = next(row_iterator)
        except StopIteration:
            raise ImportTemplateMismatchError from None
        if _row_is_blank(header_row):
            raise ImportTemplateMismatchError

        header_cells = list(header_row)
        while header_cells and _cell_is_blank(header_cells[-1]):
            header_cells.pop()

        expected_fields = {
            _normalize_header(header): field for header, field in PRODUCT_IMPORT_COLUMNS
        }
        mapping: list[tuple[int, str]] = []
        seen_fields: set[str] = set()
        for column_index, header in enumerate(header_cells):
            if not isinstance(header, str):
                raise ImportTemplateMismatchError
            field = expected_fields.get(_normalize_header(header))
            if field is None or field in seen_fields:
                raise ImportTemplateMismatchError
            mapping.append((column_index, field))
            seen_fields.add(field)
        if len(seen_fields) != len(PRODUCT_IMPORT_COLUMNS):
            raise ImportTemplateMismatchError

        rows: list[tuple[int, dict[str, object]]] = []
        for row_number, row in enumerate(row_iterator, start=2):
            if _row_is_blank(row):
                continue
            if len(rows) >= MAX_IMPORT_PRODUCTS:
                raise ImportRowLimitError
            values = list(row)
            raw = {
                field: (values[column_index] if column_index < len(values) else None)
                for column_index, field in mapping
            }
            rows.append((row_number, raw))
        if not rows:
            raise ImportNoRowsError
        return rows
    except (ImportFileInvalidError, ImportNoRowsError, ImportRowLimitError, ImportTemplateMismatchError):
        raise
    except Exception:
        raise ImportFileInvalidError from None
    finally:
        workbook.close()


def _cell_text(value: object) -> tuple[str | None, bool]:
    """Convert a cell to trimmed text; the bool reports whether it is valid."""

    if value is None:
        return "", True
    if isinstance(value, bool):
        return None, False
    if isinstance(value, str):
        return value.strip(), True
    if isinstance(value, int):
        return str(value), True
    if isinstance(value, float):
        if not math.isfinite(value):
            return None, False
        if value.is_integer():
            return str(int(value)), True
        return str(value), True
    return None, False


def _invalid_toman_message(label: str) -> str:
    return (
        f"{label} باید عدد صحیح غیرمنفی تا {format_persian_number(MAX_TOMAN_PRICE)} "
        "تومان باشد."
    )


def _parse_toman(value: object, label: str) -> tuple[int | None, str | None]:
    """Parse an optional toman cell and return whole IRR, or an error message."""

    if value is None:
        return None, None
    if isinstance(value, bool):
        return None, _invalid_toman_message(label)
    if isinstance(value, int):
        toman = value
    elif isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            return None, _invalid_toman_message(label)
        toman = int(value)
    elif isinstance(value, str):
        text = re.sub(r"[,٬\s]", "", normalize_digits(value))
        if not text:
            return None, None
        if not re.fullmatch(r"[0-9]+", text) or len(text) > 15:
            return None, _invalid_toman_message(label)
        toman = int(text)
    else:
        return None, _invalid_toman_message(label)

    if toman < 0 or toman > MAX_TOMAN_PRICE:
        return None, _invalid_toman_message(label)
    return toman * 10, None


def _parse_reorder_point(value: object) -> tuple[int, str | None]:
    invalid = (
        f"نقطه سفارش باید عدد صحیح بین ۰ تا {format_persian_number(MAX_REORDER_POINT)} باشد."
    )
    if value is None:
        return 0, None
    if isinstance(value, bool):
        return 0, invalid
    if isinstance(value, int):
        number = value
    elif isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            return 0, invalid
        number = int(value)
    elif isinstance(value, str):
        text = re.sub(r"[,٬\s]", "", normalize_digits(value))
        if not text:
            return 0, None
        if not re.fullmatch(r"[0-9]+", text) or len(text) > 9:
            return 0, invalid
        number = int(text)
    else:
        return 0, invalid

    if number < 0 or number > MAX_REORDER_POINT:
        return 0, invalid
    return number, None


def _validate_product_row(
    raw: dict[str, object],
    *,
    row_number: int,
    seen_barcodes: dict[str, int],
) -> tuple[dict[str, object] | None, list[str]]:
    errors: list[str] = []

    def read_text(
        field: str,
        label: str,
        *,
        max_length: int,
        min_length: int = 0,
        required: bool = False,
    ) -> str:
        text, valid = _cell_text(raw.get(field))
        if not valid or text is None:
            errors.append(f"{label} باید متن باشد.")
            return ""
        if not text:
            if required:
                errors.append(f"{label} الزامی است.")
            return ""
        if min_length and len(text) < min_length:
            errors.append(
                f"{label} باید حداقل {format_persian_number(min_length)} نویسه باشد."
            )
        if len(text) > max_length:
            errors.append(
                f"{label} حداکثر {format_persian_number(max_length)} نویسه است."
            )
        return text

    name = read_text("name", "نام محصول", min_length=2, max_length=200, required=True)
    generic_name = read_text("generic_name", "نام ژنریک", max_length=200) or None
    category = read_text("category", "دسته‌بندی", max_length=100) or None
    company = read_text("company", "شرکت سازنده", max_length=150) or None
    packaging = read_text("packaging", "بسته‌بندی", max_length=100) or None
    unit_text = read_text("unit", "واحد", max_length=30)
    unit = unit_text or "عدد"
    shelf_location = read_text("shelf_location", "مکان قفسه", max_length=100) or None

    barcode_text = read_text("barcode", "بارکد", max_length=80)
    barcode: str | None = None
    if barcode_text:
        try:
            barcode = normalize_barcode(barcode_text)
        except ValueError:
            errors.append("بارکد باید بین ۴ تا ۶۴ رقم باشد.")
    if barcode is not None:
        duplicate_row = seen_barcodes.get(barcode)
        if duplicate_row is not None:
            errors.append(
                f"این بارکد در ردیف {format_persian_number(duplicate_row)} نیز تکرار شده است."
            )
        else:
            seen_barcodes[barcode] = row_number

    purchase_price_irr, purchase_error = _parse_toman(
        raw.get("purchase_price_toman"), "قیمت خرید (تومان)"
    )
    if purchase_error:
        errors.append(purchase_error)
    selling_price_irr, selling_error = _parse_toman(
        raw.get("selling_price_toman"), "قیمت فروش (تومان)"
    )
    if selling_error:
        errors.append(selling_error)
    reorder_point, reorder_error = _parse_reorder_point(raw.get("reorder_point"))
    if reorder_error:
        errors.append(reorder_error)

    if errors:
        return None, errors

    return (
        {
            "name": name,
            "generic_name": generic_name,
            "barcode": barcode,
            "category": category,
            "company": company,
            "packaging": packaging,
            "unit": unit,
            "shelf_location": shelf_location,
            "purchase_price_irr": purchase_price_irr,
            "selling_price_irr": selling_price_irr,
            "reorder_point": reorder_point,
        },
        [],
    )


def import_products(
    db: Session,
    pharmacy_id: UUID,
    *,
    filename: str,
    content: bytes,
) -> int:
    """Validate an Excel product file and create all products atomically."""

    if not filename.strip().lower().endswith(".xlsx"):
        raise ImportFileTypeError
    if len(content) > MAX_IMPORT_FILE_BYTES:
        raise ImportFileTooLargeError
    if not content:
        raise ImportFileEmptyError

    rows = _read_import_rows(content)

    seen_barcodes: dict[str, int] = {}
    payloads: list[tuple[int, dict[str, object]]] = []
    collected_errors: list[str] = []
    truncated_errors = False

    for row_number, raw in rows:
        payload, row_errors = _validate_product_row(
            raw,
            row_number=row_number,
            seen_barcodes=seen_barcodes,
        )
        if not row_errors and payload is not None:
            payloads.append((row_number, payload))
            continue
        for message in row_errors:
            if len(collected_errors) >= MAX_IMPORT_ERRORS:
                truncated_errors = True
                break
            collected_errors.append(f"ردیف {format_persian_number(row_number)}: {message}")
        if truncated_errors:
            break

    if collected_errors:
        if truncated_errors:
            collected_errors.append("ممکن است خطاهای بیشتری نیز در فایل وجود داشته باشد.")
        raise ImportValidationError("\n".join(collected_errors))

    barcodes = [
        payload["barcode"]
        for _, payload in payloads
        if payload["barcode"] is not None
    ]
    if barcodes:
        existing_barcodes = set(
            db.scalars(
                select(Product.barcode).where(
                    Product.pharmacy_id == pharmacy_id,
                    Product.barcode.in_(barcodes),
                )
            ).all()
        )
        if existing_barcodes:
            conflict_errors: list[str] = []
            for row_number, payload in payloads:
                code = payload["barcode"]
                if code is not None and code in existing_barcodes:
                    conflict_errors.append(
                        f"ردیف {format_persian_number(row_number)}: "
                        "این بارکد قبلاً در این داروخانه ثبت شده است."
                    )
                    if len(conflict_errors) >= MAX_IMPORT_ERRORS:
                        conflict_errors.append(
                            "ممکن است خطاهای بیشتری نیز در فایل وجود داشته باشد."
                        )
                        break
            raise ImportValidationError("\n".join(conflict_errors))

    products = [
        Product(
            pharmacy_id=pharmacy_id,
            is_archived=False,
            **ProductCreateRequest(**payload).model_dump(),
        )
        for _, payload in payloads
    ]
    db.add_all(products)
    try:
        db.commit()
    except IntegrityError as exc:
        # The database unique constraint is the final guard for duplicate
        # barcodes (for example two simultaneous imports).
        db.rollback()
        raise DuplicateBarcodeError from exc
    return len(products)
