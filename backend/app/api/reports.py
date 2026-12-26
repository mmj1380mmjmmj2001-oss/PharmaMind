"""Alerts, reports, Excel exports, and validated Excel product import routes."""

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import ReportAuth
from app.core.database import get_db
from app.core.reports import MAX_IMPORT_FILE_BYTES
from app.schemas.inventory import BatchFilter
from app.schemas.reports import (
    InventoryValuationReportOut,
    ProductImportResultOut,
    StockMovementReportOut,
)
from app.services import excel_service, inventory_service, report_service
from app.services.auth_service import AuthContext
from app.services.product_service import DuplicateBarcodeError

router = APIRouter(prefix="/reports", tags=["reports"])

_ERROR_RESPONSES: dict[type[Exception], tuple[int, str]] = {
    report_service.InvalidReportRangeError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "تاریخ شروع گزارش نباید بعد از تاریخ پایان آن باشد.",
    ),
    report_service.ReportRangeTooLargeError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "بازه گزارش حداکثر می‌تواند ۳۶۶ روز باشد.",
    ),
    report_service.ImportFileTypeError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "فقط فایل اکسل با پسوند xlsx پذیرفته می‌شود.",
    ),
    report_service.ImportFileEmptyError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "فایل اکسل خالی است.",
    ),
    report_service.ImportFileTooLargeError: (
        status.HTTP_413_CONTENT_TOO_LARGE,
        "حجم فایل اکسل حداکثر ۲ مگابایت است.",
    ),
    report_service.ImportFileInvalidError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "فایل اکسل معتبر نیست. لطفاً از قالب استاندارد محصولات استفاده کنید.",
    ),
    report_service.ImportTemplateMismatchError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "سرستون‌های فایل با قالب ورود محصولات مطابقت ندارند. لطفاً قالب استاندارد را دانلود و استفاده کنید.",
    ),
    report_service.ImportNoRowsError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "فایل هیچ ردیف داده‌ای برای ورود ندارد.",
    ),
    report_service.ImportRowLimitError: (
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "حداکثر ۵۰۰ محصول در هر فایل قابل ورود است.",
    ),
    DuplicateBarcodeError: (
        status.HTTP_409_CONFLICT,
        "این بارکد قبلاً در این داروخانه ثبت شده است.",
    ),
}


def _pharmacy_id(auth: AuthContext) -> UUID:
    """Read the pharmacy from the session, never from request input."""

    if auth.user.pharmacy_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این حساب به داروخانه‌ای متصل نیست.",
        )
    return auth.user.pharmacy_id


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, report_service.ImportValidationError):
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=exc.message,
        )
    status_code, detail = _ERROR_RESPONSES[type(exc)]
    return HTTPException(status_code=status_code, detail=detail)


def _xlsx_response(content: bytes, filename: str) -> Response:
    return Response(
        content=content,
        media_type=excel_service.XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/valuation",
    response_model=InventoryValuationReportOut,
    summary="Inventory valuation grouped by product",
)
def valuation_report(
    auth: ReportAuth,
    db: Session = Depends(get_db),
) -> InventoryValuationReportOut:
    return report_service.valuation_report(db, _pharmacy_id(auth))


@router.get(
    "/movements",
    response_model=StockMovementReportOut,
    summary="Stock movement ledger and totals for a date range",
)
def movement_report(
    auth: ReportAuth,
    db: Session = Depends(get_db),
    from_date: date | None = None,
    to_date: date | None = None,
) -> StockMovementReportOut:
    try:
        return report_service.movement_report(
            db,
            _pharmacy_id(auth),
            from_date=from_date,
            to_date=to_date,
        )
    except report_service.ReportServiceError as exc:
        raise _http_error(exc) from exc


@router.get(
    "/export/valuation.xlsx",
    summary="Download the valuation report as an Excel workbook",
)
def export_valuation(
    auth: ReportAuth,
    db: Session = Depends(get_db),
) -> Response:
    report = report_service.valuation_report(db, _pharmacy_id(auth))
    content = excel_service.build_valuation_workbook(report)
    filename = f"pharmamind-valuation-{report.generated_for_date.isoformat()}.xlsx"
    return _xlsx_response(content, filename)


@router.get(
    "/export/batches.xlsx",
    summary="Download stock batches as an Excel workbook",
)
def export_batches(
    auth: ReportAuth,
    db: Session = Depends(get_db),
    search: Annotated[str | None, Query(max_length=100)] = None,
    status_filter: Annotated[BatchFilter, Query(alias="status")] = "in_stock",
    product_id: UUID | None = None,
) -> Response:
    today = inventory_service.today_in_tehran()
    batches = inventory_service.list_batches(
        db,
        _pharmacy_id(auth),
        search=search,
        status=status_filter,
        product_id=product_id,
    )
    content = excel_service.build_batches_workbook(batches, today)
    filename = f"pharmamind-batches-{today.isoformat()}.xlsx"
    return _xlsx_response(content, filename)


@router.get(
    "/export/movements.xlsx",
    summary="Download stock movements for a date range as an Excel workbook",
)
def export_movements(
    auth: ReportAuth,
    db: Session = Depends(get_db),
    from_date: date | None = None,
    to_date: date | None = None,
) -> Response:
    try:
        report = report_service.movement_report(
            db,
            _pharmacy_id(auth),
            from_date=from_date,
            to_date=to_date,
        )
    except report_service.ReportServiceError as exc:
        raise _http_error(exc) from exc
    content = excel_service.build_movements_workbook(report)
    filename = (
        f"pharmamind-movements-{report.from_date.isoformat()}"
        f"_to_{report.to_date.isoformat()}.xlsx"
    )
    return _xlsx_response(content, filename)


@router.get(
    "/import/products/template.xlsx",
    summary="Download the product import Excel template",
)
def download_product_template(auth: ReportAuth) -> Response:
    content = excel_service.build_product_template()
    return _xlsx_response(content, "pharmamind-products-template.xlsx")


@router.post(
    "/import/products",
    response_model=ProductImportResultOut,
    status_code=status.HTTP_201_CREATED,
    summary="Validate and import products from an Excel workbook",
)
def import_products(
    auth: ReportAuth,
    file: Annotated[UploadFile, File(description="فایل اکسل محصولات")],
    db: Session = Depends(get_db),
) -> ProductImportResultOut:
    filename = file.filename or ""
    try:
        content = file.file.read(MAX_IMPORT_FILE_BYTES + 1)
    finally:
        file.file.close()

    try:
        imported_count = report_service.import_products(
            db,
            _pharmacy_id(auth),
            filename=filename,
            content=content,
        )
    except (report_service.ProductImportError, DuplicateBarcodeError) as exc:
        raise _http_error(exc) from exc
    return ProductImportResultOut(imported_count=imported_count)
