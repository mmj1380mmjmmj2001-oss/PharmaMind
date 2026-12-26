"""Tests for M5 alerts, inventory reports, Excel exports, and validated import."""

import zipfile
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from uuid import UUID

from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.inventory import NEAR_EXPIRY_DAYS
from app.core.jalali import (
    format_jalali_date,
    format_jalali_datetime,
    format_persian_number,
    gregorian_to_jalali,
    jalali_to_gregorian,
)
from app.core.reports import (
    MAX_IMPORT_ARCHIVE_ENTRIES,
    MAX_IMPORT_FILE_BYTES,
    MAX_IMPORT_PRODUCTS,
    MAX_IMPORT_UNCOMPRESSED_BYTES,
    MAX_REORDER_POINT,
    MAX_TOMAN_PRICE,
    PRODUCT_IMPORT_COLUMNS,
)
from app.core.security import hash_password
from app.main import app
from app.models import InventoryBatch, Product, StockMovement, User, UserRole
from app.services import report_service
from app.services.excel_service import XLSX_MEDIA_TYPE
from app.services.inventory_service import today_in_tehran

OWNER_PASSWORD = "OwnerPass123"
STAFF_PASSWORD = "StaffPass123"
OWNER_A_MOBILE = "09130000011"
OWNER_B_MOBILE = "09130000012"
MANAGER_MOBILE = "09131112201"
EMPLOYEE_MOBILE = "09131112202"
DISTRIBUTOR_MOBILE = "09131112203"

TEMPLATE_HEADERS = [header for header, _ in PRODUCT_IMPORT_COLUMNS]
VALUATION_HEADERS = [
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
BATCH_HEADERS = [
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
MOVEMENT_HEADERS = [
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


def register_pharmacy(
    client: TestClient,
    *,
    pharmacy_name: str = "داروخانه سلامت",
    owner_full_name: str = "سارا محمدی",
    mobile_number: str = OWNER_A_MOBILE,
) -> dict:
    response = client.post(
        "/api/v1/auth/register",
        json={
            "pharmacy_name": pharmacy_name,
            "owner_full_name": owner_full_name,
            "mobile_number": mobile_number,
            "password": OWNER_PASSWORD,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def log_in(client: TestClient, mobile_number: str, password: str):
    return client.post(
        "/api/v1/auth/login",
        json={"mobile_number": mobile_number, "password": password},
    )


def create_staff(client: TestClient, *, full_name: str, mobile_number: str, role: str) -> dict:
    response = client.post(
        "/api/v1/staff",
        json={
            "full_name": full_name,
            "mobile_number": mobile_number,
            "password": STAFF_PASSWORD,
            "role": role,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def product_payload(**overrides: object) -> dict[str, object]:
    return {
        "name": "استامینوفن ۵۰۰",
        "generic_name": "Paracetamol",
        "barcode": "6260000111",
        "category": "قرص",
        "company": "داروسازی ایران",
        "packaging": "جعبه",
        "unit": "عدد",
        "shelf_location": "قفسه A-2",
        "purchase_price_irr": 15_000,
        "selling_price_irr": 25_000,
        "reorder_point": 10,
        **overrides,
    }


def create_product(client: TestClient, **overrides: object) -> dict:
    response = client.post("/api/v1/products", json=product_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def future(days: int) -> date:
    return today_in_tehran() + timedelta(days=days)


def receive_stock(
    client: TestClient,
    product_id: str,
    *,
    batch_number: str = "LOT-100",
    expiry_date: date | None = None,
    quantity: int = 20,
    note: str | None = None,
):
    payload: dict[str, object] = {
        "product_id": product_id,
        "batch_number": batch_number,
        "expiry_date": (expiry_date or future(180)).isoformat(),
        "quantity": quantity,
    }
    if note is not None:
        payload["note"] = note
    return client.post("/api/v1/inventory/receipts", json=payload)


def receive_ok(client: TestClient, product_id: str, **kwargs: object) -> dict:
    response = receive_stock(client, product_id, **kwargs)
    assert response.status_code == 201, response.text
    return response.json()


def set_batch_expiry(db: Session, batch_id: str, expiry: date) -> None:
    batch = db.scalars(
        select(InventoryBatch).where(InventoryBatch.id == UUID(batch_id))
    ).one()
    batch.expiry_date = expiry
    db.commit()


def set_movement_time(db: Session, movement_id: str, created_at: datetime) -> None:
    movement = db.scalars(
        select(StockMovement).where(StockMovement.id == UUID(movement_id))
    ).one()
    movement.created_at = created_at
    db.commit()


def make_workbook(
    rows: list[list[object]],
    *,
    headers: list[str] | None = None,
    sheet_title: str = "محصولات",
) -> bytes:
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = sheet_title
    worksheet.append(headers if headers is not None else TEMPLATE_HEADERS)
    for row in rows:
        if row:
            worksheet.append(row)
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def upload_products(
    client: TestClient,
    content: bytes,
    filename: str = "products.xlsx",
):
    return client.post(
        "/api/v1/reports/import/products",
        files={"file": (filename, content, XLSX_MEDIA_TYPE)},
    )


def open_xlsx(content: bytes):
    return load_workbook(BytesIO(content))


def sheet_rows(worksheet) -> list[list[object]]:
    return [list(row) for row in worksheet.iter_rows(values_only=True)]


def summary_map(worksheet) -> dict[str, object]:
    return {row[0]: row[1] for row in worksheet.iter_rows(min_row=2, values_only=True)}


# ---------------------------------------------------------------------------
# Alerts and reports
# ---------------------------------------------------------------------------


def test_inventory_alerts_cover_low_stock_expired_and_near_expiry(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    today = today_in_tehran()

    p_low = create_product(
        client,
        name="داروی کمبود شدید",
        barcode="10000101",
        generic_name="GenLow",
        purchase_price_irr=15_000,
        reorder_point=10,
    )
    p_low_near = receive_ok(
        client, p_low["id"], batch_number="LOW-NEAR", expiry_date=future(30), quantity=4
    )["batch"]
    p_low_expired = receive_ok(
        client, p_low["id"], batch_number="LOW-EXP", expiry_date=future(5), quantity=6
    )["batch"]
    set_batch_expiry(db, p_low_expired["id"], today - timedelta(days=1))

    p_moderate = create_product(
        client,
        name="داروی کمبود متوسط",
        barcode="10000102",
        generic_name=None,
        unit="جعبه",
        purchase_price_irr=None,
        reorder_point=5,
    )
    p_moderate_expired = receive_ok(
        client, p_moderate["id"], batch_number="MOD-EXP", expiry_date=future(3), quantity=9
    )["batch"]
    set_batch_expiry(db, p_moderate_expired["id"], today - timedelta(days=2))

    p_ok = create_product(
        client,
        name="داروی کافی",
        barcode="10000103",
        reorder_point=5,
        purchase_price_irr=10_000,
    )
    receive_ok(
        client, p_ok["id"], batch_number="OK-VALID", expiry_date=future(91), quantity=5
    )

    p_boundary = create_product(
        client,
        name="داروی مرزی",
        barcode="10000104",
        reorder_point=2,
        purchase_price_irr=20_000,
    )
    bnd_90 = receive_ok(
        client, p_boundary["id"], batch_number="BND-90", expiry_date=future(90), quantity=2
    )["batch"]
    bnd_today = receive_ok(
        client, p_boundary["id"], batch_number="BND-TODAY", expiry_date=future(0), quantity=1
    )["batch"]

    p_soldout = create_product(
        client,
        name="داروی بدون موجودی",
        barcode="10000105",
        reorder_point=1,
    )
    zero_batch = receive_ok(
        client, p_soldout["id"], batch_number="ZERO-NEAR", expiry_date=future(1), quantity=3
    )["batch"]
    counted = client.post(
        f"/api/v1/inventory/batches/{zero_batch['id']}/count",
        json={"counted_quantity": 0},
    )
    assert counted.status_code == 200, counted.text

    p_archived = create_product(
        client,
        name="داروی بایگانی",
        barcode="10000106",
        reorder_point=50,
    )
    arch_near = receive_ok(
        client, p_archived["id"], batch_number="ARCH-NEAR", expiry_date=future(10), quantity=2
    )["batch"]
    assert (
        client.patch(
            f"/api/v1/products/{p_archived['id']}", json={"is_archived": True}
        ).status_code
        == 200
    )

    response = client.get("/api/v1/inventory/alerts")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    body = response.json()

    assert body["generated_for_date"] == today.isoformat()
    assert body["near_expiry_days"] == NEAR_EXPIRY_DAYS
    assert set(body) == {"generated_for_date", "near_expiry_days", "low_stock", "expired", "near_expiry"}

    low = body["low_stock"]
    assert [(item["product_id"], item["shortage"]) for item in low] == [
        (p_low["id"], 6),
        (p_moderate["id"], 5),
        (p_soldout["id"], 1),
    ]
    assert [(item["sellable_quantity"], item["reorder_point"]) for item in low] == [
        (4, 10),
        (0, 5),
        (0, 1),
    ]
    assert low[0]["product_name"] == "داروی کمبود شدید"
    assert low[0]["product_generic_name"] == "GenLow"
    assert low[0]["product_unit"] == "عدد"
    assert low[1]["product_generic_name"] is None
    assert low[1]["product_unit"] == "جعبه"
    assert all(p_archived["id"] != item["product_id"] for item in low)
    assert all("pharmacy_id" not in item for item in low)

    expired = body["expired"]
    assert [(item["batch_id"], item["days_until_expiry"], item["quantity_on_hand"]) for item in expired] == [
        (p_moderate_expired["id"], -2, 9),
        (p_low_expired["id"], -1, 6),
    ]
    assert [item["product_name"] for item in expired] == [
        "داروی کمبود متوسط",
        "داروی کمبود شدید",
    ]

    near = body["near_expiry"]
    assert [(item["batch_id"], item["days_until_expiry"]) for item in near] == [
        (bnd_today["id"], 0),
        (arch_near["id"], 10),
        (p_low_near["id"], 30),
        (bnd_90["id"], 90),
    ]
    assert [item["product_name"] for item in near] == [
        "داروی مرزی",
        "داروی بایگانی",
        "داروی کمبود شدید",
        "داروی مرزی",
    ]
    assert [item["product_is_archived"] for item in near] == [False, True, False, False]
    assert [item["quantity_on_hand"] for item in near] == [1, 2, 4, 2]
    assert all(item["days_until_expiry"] >= 0 for item in near)
    assert all(item["batch_number"] != "ZERO-NEAR" for item in near)
    assert all("pharmacy_id" not in item for item in near)

    summary = client.get("/api/v1/inventory/summary").json()
    assert summary["low_stock_products"] == len(low) == 3
    assert summary["near_expiry_batches"] == len(near) == 4
    assert summary["expired_batches"] == len(expired) == 2
    assert summary["in_stock_batches"] == 7


def test_valuation_report_groups_products_and_matches_summary(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    today = today_in_tehran()

    p1 = create_product(
        client,
        name="داروی الف",
        barcode="10000201",
        generic_name="Gen1",
        unit="عدد",
        purchase_price_irr=2_000,
        reorder_point=100,
    )
    p1_expired = receive_ok(
        client, p1["id"], batch_number="P1-EXP", expiry_date=future(20), quantity=4
    )["batch"]
    set_batch_expiry(db, p1_expired["id"], future(-1))
    receive_ok(client, p1["id"], batch_number="P1-NEAR", expiry_date=future(90), quantity=3)
    receive_ok(client, p1["id"], batch_number="P1-FAR", expiry_date=future(91), quantity=5)
    p1_zero = receive_ok(
        client, p1["id"], batch_number="P1-ZERO", expiry_date=future(50), quantity=2
    )["batch"]
    assert (
        client.post(
            f"/api/v1/inventory/batches/{p1_zero['id']}/count",
            json={"counted_quantity": 0},
        ).status_code
        == 200
    )

    p2 = create_product(
        client,
        name="داروی ب",
        barcode="10000202",
        generic_name=None,
        unit="شیشه",
        purchase_price_irr=None,
        reorder_point=1,
    )
    receive_ok(client, p2["id"], batch_number="P2-NEAR", expiry_date=future(10), quantity=2)
    receive_ok(client, p2["id"], batch_number="P2-FAR", expiry_date=future(100), quantity=6)

    p3 = create_product(
        client,
        name="داروی بایگانی",
        barcode="10000203",
        generic_name=None,
        unit="جعبه",
        purchase_price_irr=0,
        reorder_point=50,
    )
    receive_ok(client, p3["id"], batch_number="P3-FAR", expiry_date=future(200), quantity=1)
    assert (
        client.patch(
            f"/api/v1/products/{p3['id']}", json={"is_archived": True}
        ).status_code
        == 200
    )
    create_product(client, name="داروی بدون بچ", barcode="10000204", purchase_price_irr=5_000)

    response = client.get("/api/v1/reports/valuation")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["generated_for_date"] == today.isoformat()
    assert body["near_expiry_days"] == NEAR_EXPIRY_DAYS
    assert [row["product_id"] for row in body["rows"]] == [p1["id"], p2["id"], p3["id"]]

    rows = body["rows"]
    assert rows[0] == {
        "product_id": p1["id"],
        "product_name": "داروی الف",
        "product_generic_name": "Gen1",
        "product_unit": "عدد",
        "product_is_archived": False,
        "purchase_price_irr": 2_000,
        "total_quantity": 12,
        "sellable_quantity": 8,
        "expired_quantity": 4,
        "near_expiry_quantity": 3,
        "inventory_value_irr": 24_000,
    }
    assert rows[1]["total_quantity"] == 8
    assert rows[1]["sellable_quantity"] == 8
    assert rows[1]["expired_quantity"] == 0
    assert rows[1]["near_expiry_quantity"] == 2
    assert rows[1]["purchase_price_irr"] is None
    assert rows[1]["inventory_value_irr"] is None
    assert rows[1]["product_unit"] == "شیشه"
    assert rows[1]["product_generic_name"] is None
    assert rows[2]["product_is_archived"] is True
    assert rows[2]["total_quantity"] == 1
    assert rows[2]["sellable_quantity"] == 1
    assert rows[2]["near_expiry_quantity"] == 0
    assert rows[2]["purchase_price_irr"] == 0
    assert rows[2]["inventory_value_irr"] == 0
    assert all("pharmacy_id" not in row for row in rows)

    assert body["totals"] == {
        "product_count": 3,
        "total_quantity": 21,
        "sellable_quantity": 17,
        "expired_quantity": 4,
        "near_expiry_quantity": 5,
        "inventory_value_irr": 24_000,
        "unpriced_products": 1,
    }
    summary = client.get("/api/v1/inventory/summary").json()
    assert summary["inventory_value_irr"] == body["totals"]["inventory_value_irr"]
    assert summary["in_stock_batches"] == 6


def test_movement_report_date_range_boundaries_and_totals(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    product = create_product(client, reorder_point=0)

    out_before = receive_ok(
        client, product["id"], batch_number="OUT-A", expiry_date=future(180), quantity=7
    )
    first = receive_ok(
        client, product["id"], batch_number="LOT-RANGE", expiry_date=future(180), quantity=20
    )
    batch_id = first["batch"]["id"]
    counted = client.post(
        f"/api/v1/inventory/batches/{batch_id}/count",
        json={"counted_quantity": 18, "note": "شمارش"},
    )
    assert counted.status_code == 200, counted.text
    adjust_down = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": -3, "note": "کسر موجودی"},
    )
    assert adjust_down.status_code == 200, adjust_down.text
    adjust_up = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": 5, "note": "افزایش موجودی"},
    )
    assert adjust_up.status_code == 200, adjust_up.text
    second = receive_ok(
        client, product["id"], batch_number="LOT-RANGE", expiry_date=future(180), quantity=4
    )
    out_after = receive_ok(
        client, product["id"], batch_number="OUT-B", expiry_date=future(180), quantity=9
    )

    set_movement_time(db, out_before["movement"]["id"], datetime(2026, 12, 25, 20, 29, 59, tzinfo=UTC))
    set_movement_time(db, first["movement"]["id"], datetime(2026, 12, 25, 20, 30, 0, tzinfo=UTC))
    set_movement_time(db, counted.json()["movement"]["id"], datetime(2026, 12, 26, 10, 0, 0, tzinfo=UTC))
    set_movement_time(db, adjust_down.json()["movement"]["id"], datetime(2026, 12, 26, 11, 0, 0, tzinfo=UTC))
    set_movement_time(db, adjust_up.json()["movement"]["id"], datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC))
    set_movement_time(db, second["movement"]["id"], datetime(2026, 12, 26, 20, 29, 59, tzinfo=UTC))
    set_movement_time(db, out_after["movement"]["id"], datetime(2026, 12, 26, 20, 30, 0, tzinfo=UTC))

    start_at, end_at = report_service.tehran_day_bounds(date(2026, 12, 26), date(2026, 12, 26))
    assert start_at == datetime(2026, 12, 25, 20, 30, 0, tzinfo=UTC)
    assert end_at == datetime(2026, 12, 26, 20, 30, 0, tzinfo=UTC)

    response = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2026-12-26", "to_date": "2026-12-26"},
    )
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["from_date"] == "2026-12-26"
    assert body["to_date"] == "2026-12-26"
    rows = body["rows"]
    assert [row["id"] for row in rows] == [
        second["movement"]["id"],
        adjust_up.json()["movement"]["id"],
        adjust_down.json()["movement"]["id"],
        counted.json()["movement"]["id"],
        first["movement"]["id"],
    ]
    assert [row["movement_type"] for row in rows] == [
        "receipt",
        "adjustment",
        "adjustment",
        "count",
        "receipt",
    ]
    assert rows[0]["note"] is None
    assert rows[1]["note"] == "افزایش موجودی"
    assert rows[1]["performed_by_name"] == "سارا محمدی"
    assert rows[1]["performed_by_role"] == "owner"
    assert all(
        key not in row
        for row in rows
        for key in ("pharmacy_id", "performed_by_user_id", "password", "password_hash")
    )
    assert body["summary"] == {
        "movement_count": 5,
        "receipt_quantity": 24,
        "count_net_delta": -2,
        "adjustment_net_delta": 2,
        "net_delta": 24,
    }

    previous_day = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2026-12-25", "to_date": "2026-12-25"},
    ).json()
    assert [row["id"] for row in previous_day["rows"]] == [out_before["movement"]["id"]]
    assert previous_day["summary"] == {
        "movement_count": 1,
        "receipt_quantity": 7,
        "count_net_delta": 0,
        "adjustment_net_delta": 0,
        "net_delta": 7,
    }

    next_day = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2026-12-27", "to_date": "2026-12-27"},
    ).json()
    assert [row["id"] for row in next_day["rows"]] == [out_after["movement"]["id"]]

    empty = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2026-11-01", "to_date": "2026-11-30"},
    )
    assert empty.status_code == 200
    assert empty.json()["rows"] == []
    assert empty.json()["summary"] == {
        "movement_count": 0,
        "receipt_quantity": 0,
        "count_net_delta": 0,
        "adjustment_net_delta": 0,
        "net_delta": 0,
    }

    today = today_in_tehran()
    defaults = client.get("/api/v1/reports/movements").json()
    assert defaults["to_date"] == today.isoformat()
    assert defaults["from_date"] == (today - timedelta(days=29)).isoformat()

    only_to = client.get(
        "/api/v1/reports/movements", params={"to_date": today.isoformat()}
    ).json()
    assert only_to["from_date"] == (today - timedelta(days=29)).isoformat()
    assert only_to["to_date"] == today.isoformat()
    only_from = client.get(
        "/api/v1/reports/movements", params={"from_date": today.isoformat()}
    )
    assert only_from.status_code == 200
    assert only_from.json()["from_date"] == today.isoformat()
    assert only_from.json()["to_date"] == today.isoformat()

    invalid_order = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2026-12-27", "to_date": "2026-12-26"},
    )
    assert invalid_order.status_code == 422
    assert invalid_order.json()["detail"] == "تاریخ شروع گزارش نباید بعد از تاریخ پایان آن باشد."

    too_large = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2025-12-25", "to_date": "2026-12-26"},
    )
    assert too_large.status_code == 422
    assert too_large.json()["detail"] == "بازه گزارش حداکثر می‌تواند ۳۶۶ روز باشد."

    exact_year = client.get(
        "/api/v1/reports/movements",
        params={"from_date": "2025-12-26", "to_date": "2026-12-26"},
    )
    assert exact_year.status_code == 200, exact_year.text

    assert (
        client.get(
            "/api/v1/reports/movements", params={"from_date": "not-a-date"}
        ).status_code
        == 422
    )

    owner = client.get("/api/v1/auth/me").json()
    assert owner["pharmacy"]["id"]


def test_report_range_defaults_are_calculated_from_tehran_today() -> None:
    fixed_today = date(2026, 3, 21)
    assert report_service.resolve_movement_range(None, None, today=fixed_today) == (
        date(2026, 2, 20),
        fixed_today,
    )
    assert report_service.resolve_movement_range(date(2026, 3, 1), None, today=fixed_today) == (
        date(2026, 3, 1),
        fixed_today,
    )
    assert report_service.resolve_movement_range(None, date(2026, 3, 10), today=fixed_today) == (
        date(2026, 2, 9),
        date(2026, 3, 10),
    )
    try:
        report_service.resolve_movement_range(date(2026, 3, 22), date(2026, 3, 21), today=fixed_today)
    except report_service.InvalidReportRangeError:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected InvalidReportRangeError")
    try:
        report_service.resolve_movement_range(date(2025, 3, 20), date(2026, 3, 21), today=fixed_today)
    except report_service.ReportRangeTooLargeError:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected ReportRangeTooLargeError")


def test_tehran_day_bounds_handle_iran_time_without_dst() -> None:
    assert report_service.tehran_day_bounds(date(2026, 6, 22), date(2026, 6, 22)) == (
        datetime(2026, 6, 21, 20, 30, tzinfo=UTC),
        datetime(2026, 6, 22, 20, 30, tzinfo=UTC),
    )
    assert report_service.tehran_day_bounds(date(2026, 12, 26), date(2026, 12, 26)) == (
        datetime(2026, 12, 25, 20, 30, tzinfo=UTC),
        datetime(2026, 12, 26, 20, 30, tzinfo=UTC),
    )


def test_jalali_helpers_round_trip_and_known_dates() -> None:
    known = [
        (date(2024, 2, 29), (1402, 12, 10)),
        (date(2024, 3, 20), (1403, 1, 1)),
        (date(2025, 3, 20), (1403, 12, 30)),
        (date(2025, 3, 21), (1404, 1, 1)),
        (date(2026, 3, 20), (1404, 12, 29)),
        (date(2026, 3, 21), (1405, 1, 1)),
        (date(2026, 12, 26), (1405, 10, 5)),
        (date(2027, 3, 21), (1406, 1, 1)),
    ]
    for gregorian, jalali in known:
        assert gregorian_to_jalali(gregorian) == jalali
        assert jalali_to_gregorian(*jalali) == gregorian
    assert format_jalali_date(date(2026, 12, 26)) == "۵ دی ۱۴۰۵"
    assert format_persian_number(1_000_000) == "۱٬۰۰۰٬۰۰۰"
    assert format_jalali_datetime(datetime(2026, 12, 26, 10, 30, tzinfo=UTC)) == "۵ دی ۱۴۰۵، ۱۴:۰۰"
    for bad in [(1405, 13, 1), (1405, 1, 32), (1405, 0, 1), (1405, 1, 0)]:
        try:
            jalali_to_gregorian(*bad)
        except ValueError:
            pass
        else:  # pragma: no cover
            raise AssertionError(f"expected ValueError for {bad}")


# ---------------------------------------------------------------------------
# Excel exports
# ---------------------------------------------------------------------------


def test_valuation_excel_export_has_rtl_persian_headers_and_safe_cells(
    client: TestClient,
) -> None:
    register_pharmacy(client)
    today = today_in_tehran()
    formula_name = "=1+1"
    priced = create_product(
        client,
        name=formula_name,
        barcode="20000001",
        generic_name="GenExport",
        unit="عدد",
        purchase_price_irr=12_345,
    )
    unpriced = create_product(
        client,
        name="داروی بدون قیمت",
        barcode="20000002",
        purchase_price_irr=None,
    )
    receive_ok(client, priced["id"], batch_number="EXP-1", expiry_date=future(180), quantity=2)
    receive_ok(client, unpriced["id"], batch_number="EXP-2", expiry_date=future(180), quantity=1)

    response = client.get("/api/v1/reports/export/valuation.xlsx")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    assert response.headers["cache-control"] == "no-store"
    assert (
        response.headers["content-disposition"]
        == f'attachment; filename="pharmamind-valuation-{today.isoformat()}.xlsx"'
    )

    workbook = open_xlsx(response.content)
    assert workbook.sheetnames == ["ارزش موجودی", "خلاصه"]
    worksheet = workbook["ارزش موجودی"]
    assert worksheet.sheet_view.rightToLeft is True
    assert worksheet.freeze_panes == "A2"
    rows = sheet_rows(worksheet)
    assert rows[0] == VALUATION_HEADERS
    assert len(rows) == 3
    row = rows[1]
    assert row[0] == formula_name
    assert worksheet["A2"].data_type == "s"
    assert row[1] == "GenExport"
    assert row[2] == "عدد"
    assert row[3] == "فعال"
    assert row[4] == 1_234  # IRR is shown in whole toman (12345 // 10)
    assert row[5:9] == [2, 2, 0, 0]
    assert row[9] == 2_469  # 24690 IRR -> 2469 toman
    assert worksheet["F2"].data_type == "n"
    assert rows[2][0] == "داروی بدون قیمت"
    assert rows[2][4] == "ثبت نشده"
    assert rows[2][9] == "ثبت نشده"

    summary = workbook["خلاصه"]
    assert summary.sheet_view.rightToLeft is True
    values = summary_map(summary)
    assert values["تاریخ گزارش"] == format_jalali_date(today)
    assert values["بازه نزدیک انقضا (روز)"] == NEAR_EXPIRY_DAYS
    assert values["تعداد محصولات دارای موجودی"] == 2
    assert values["موجودی کل"] == 3
    assert values["موجودی قابل فروش"] == 3
    assert values["موجودی منقضی"] == 0
    assert values["موجودی نزدیک انقضا"] == 0
    assert values["ارزش موجودی (تومان)"] == 2_469
    assert values["محصولات بدون قیمت خرید"] == 1


def test_batches_excel_export_filters_escapes_and_formats_jalali(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    today = today_in_tehran()
    product = create_product(
        client,
        name="داروی الف",
        barcode="20000101",
        generic_name="GenBatch",
        unit="عدد",
        shelf_location="قفسه ۱",
    )
    receive_ok(client, product["id"], batch_number="LOT-EXP", expiry_date=future(20), quantity=3)
    expired = client.get(
        "/api/v1/inventory/batches", params={"search": "LOT-EXP", "status": "all"}
    ).json()[0]
    set_batch_expiry(db, expired["id"], future(-2))

    receive_ok(client, product["id"], batch_number="LOT-NEAR", expiry_date=future(10), quantity=5)
    receive_ok(client, product["id"], batch_number="LOT-VALID", expiry_date=future(180), quantity=7)
    zero = receive_ok(
        client, product["id"], batch_number="LOT-ZERO", expiry_date=future(5), quantity=2
    )["batch"]
    assert (
        client.post(
            f"/api/v1/inventory/batches/{zero['id']}/count",
            json={"counted_quantity": 0},
        ).status_code
        == 200
    )

    archived = create_product(
        client,
        name="داروی بایگانی",
        barcode="20000102",
        generic_name=None,
        shelf_location=None,
    )
    receive_ok(
        client, archived["id"], batch_number="ARCH-1", expiry_date=future(3), quantity=4
    )
    assert (
        client.patch(
            f"/api/v1/products/{archived['id']}", json={"is_archived": True}
        ).status_code
        == 200
    )

    response = client.get("/api/v1/reports/export/batches.xlsx")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    assert response.headers["cache-control"] == "no-store"
    assert (
        response.headers["content-disposition"]
        == f'attachment; filename="pharmamind-batches-{today.isoformat()}.xlsx"'
    )
    workbook = open_xlsx(response.content)
    worksheet = workbook["بچ‌های موجودی"]
    assert worksheet.sheet_view.rightToLeft is True
    rows = sheet_rows(worksheet)
    assert rows[0] == BATCH_HEADERS
    assert [row[2] for row in rows[1:]] == ["LOT-EXP", "ARCH-1", "LOT-NEAR", "LOT-VALID"]
    assert [row[4] for row in rows[1:]] == ["منقضی", "نزدیک انقضا", "نزدیک انقضا", "معتبر"]
    assert rows[1][3] == format_jalali_date(future(-2))
    assert rows[1][5] == -2
    assert rows[1][6] == 3
    assert rows[1][10] == "فعال"
    assert rows[2][10] == "بایگانی‌شده"
    assert not rows[2][1]
    assert not rows[2][9]
    assert rows[3][6] == 5
    assert rows[4][3] == format_jalali_date(future(180))
    assert rows[4][5] == 180
    assert all("LOT-ZERO" != row[2] for row in rows[1:])

    expiring = open_xlsx(
        client.get(
            "/api/v1/reports/export/batches.xlsx", params={"status": "expiring_soon"}
        ).content
    )
    expiring_rows = sheet_rows(expiring["بچ‌های موجودی"])
    assert [row[2] for row in expiring_rows[1:]] == ["ARCH-1", "LOT-NEAR"]

    only_expired = open_xlsx(
        client.get(
            "/api/v1/reports/export/batches.xlsx", params={"status": "expired"}
        ).content
    )
    assert [row[2] for row in sheet_rows(only_expired["بچ‌های موجودی"])[1:]] == ["LOT-EXP"]

    all_rows = open_xlsx(
        client.get(
            "/api/v1/reports/export/batches.xlsx", params={"status": "all", "search": "LOT-ZERO"}
        ).content
    )
    zero_rows = sheet_rows(all_rows["بچ‌های موجودی"])
    assert [row[2] for row in zero_rows[1:]] == ["LOT-ZERO"]
    assert zero_rows[1][6] == 0

    assert (
        client.get(
            "/api/v1/reports/export/batches.xlsx", params={"status": "invalid"}
        ).status_code
        == 422
    )


def test_movements_excel_export_uses_range_totals_and_literal_strings(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    product = create_product(client, name="داروی حرکت", barcode="20000201")
    first = receive_ok(
        client,
        product["id"],
        batch_number="LOT-MOVE",
        expiry_date=future(180),
        quantity=20,
        note="دریافت اول",
    )
    batch_id = first["batch"]["id"]
    counted = client.post(
        f"/api/v1/inventory/batches/{batch_id}/count",
        json={"counted_quantity": 18, "note": "شمارش دوره‌ای"},
    )
    assert counted.status_code == 200
    adjusted = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": -3, "note": "=SUM(1,2)"},
    )
    assert adjusted.status_code == 200, adjusted.text

    stamp = datetime(2026, 12, 26, 10, 30, 0, tzinfo=UTC)
    set_movement_time(db, first["movement"]["id"], stamp)
    set_movement_time(db, counted.json()["movement"]["id"], stamp + timedelta(hours=1))
    set_movement_time(db, adjusted.json()["movement"]["id"], stamp + timedelta(hours=2))

    response = client.get(
        "/api/v1/reports/export/movements.xlsx",
        params={"from_date": "2026-12-26", "to_date": "2026-12-26"},
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    assert response.headers["cache-control"] == "no-store"
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="pharmamind-movements-2026-12-26_to_2026-12-26.xlsx"'
    )

    workbook = open_xlsx(response.content)
    assert workbook.sheetnames == ["حرکات انبار", "خلاصه"]
    worksheet = workbook["حرکات انبار"]
    assert worksheet.sheet_view.rightToLeft is True
    rows = sheet_rows(worksheet)
    assert rows[0] == MOVEMENT_HEADERS
    assert len(rows) == 4
    assert [row[1] for row in rows[1:]] == ["اصلاح", "شمارش", "دریافت"]
    assert rows[1][0] == format_jalali_datetime(stamp + timedelta(hours=2))
    assert rows[1][2] == "داروی حرکت"
    assert rows[1][3] == "LOT-MOVE"
    assert rows[1][4] == format_jalali_date(future(180))
    assert rows[1][5:7] == [-3, 15]
    assert rows[1][7] == "سارا محمدی"
    assert rows[1][8] == "مالک داروخانه"
    assert rows[1][9] == "=SUM(1,2)"
    assert worksheet["J2"].data_type == "s"
    assert rows[3][5] == 20
    assert rows[3][6] == 20

    summary = summary_map(workbook["خلاصه"])
    assert summary["از تاریخ"] == format_jalali_date(date(2026, 12, 26))
    assert summary["تا تاریخ"] == format_jalali_date(date(2026, 12, 26))
    assert summary["تعداد حرکات"] == 3
    assert summary["مجموع دریافت"] == 20
    assert summary["خالص شمارش"] == -2
    assert summary["خالص اصلاح"] == -3
    assert summary["خالص تغییر موجودی"] == 15

    invalid = client.get(
        "/api/v1/reports/export/movements.xlsx",
        params={"from_date": "2026-12-27", "to_date": "2026-12-26"},
    )
    assert invalid.status_code == 422
    assert invalid.json()["detail"] == "تاریخ شروع گزارش نباید بعد از تاریخ پایان آن باشد."

    too_large = client.get(
        "/api/v1/reports/export/movements.xlsx",
        params={"from_date": "2025-12-25", "to_date": "2026-12-26"},
    )
    assert too_large.status_code == 422
    assert too_large.json()["detail"] == "بازه گزارش حداکثر می‌تواند ۳۶۶ روز باشد."


def test_product_template_round_trips_into_import(client: TestClient) -> None:
    register_pharmacy(client)
    response = client.get("/api/v1/reports/import/products/template.xlsx")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    assert response.headers["cache-control"] == "no-store"
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="pharmamind-products-template.xlsx"'
    )

    workbook = open_xlsx(response.content)
    assert workbook.sheetnames == ["محصولات", "راهنما"]
    worksheet = workbook["محصولات"]
    assert worksheet.sheet_view.rightToLeft is True
    assert worksheet.sheet_view.rightToLeft is True
    rows = sheet_rows(worksheet)
    assert rows == [TEMPLATE_HEADERS]
    assert workbook["راهنما"].sheet_view.rightToLeft is True

    worksheet.append(
        [
            "داروی آزمایشی",
            "Generic",
            "۱۲۳۴-۵۶۷۸",
            "قرص",
            "شرکت",
            "جعبه",
            "عدد",
            "قفسه",
            "۱۲٬۵۰۰",
            "20000",
            5,
        ]
    )
    buffer = BytesIO()
    workbook.save(buffer)
    imported = upload_products(client, buffer.getvalue(), "template-filled.xlsx")
    assert imported.status_code == 201, imported.text
    assert imported.json() == {"imported_count": 1}

    products = client.get("/api/v1/products").json()
    assert len(products) == 1
    item = products[0]
    assert item["name"] == "داروی آزمایشی"
    assert item["barcode"] == "12345678"
    assert item["purchase_price_irr"] == 125_000
    assert item["selling_price_irr"] == 200_000
    assert item["reorder_point"] == 5
    assert item["is_archived"] is False


# ---------------------------------------------------------------------------
# Validated Excel import
# ---------------------------------------------------------------------------


def test_import_products_normalizes_values_and_defaults(client: TestClient, db: Session) -> None:
    owner = register_pharmacy(client)
    rows = [
        [
            "  استامینوفن ۵۰۰  ",
            "Paracetamol",
            "۱۲۳۴-۵۶۷۸",
            "قرص",
            "شرکت الف",
            "جعبه",
            "عدد",
            "قفسه A",
            "۱۲٬۵۰۰",
            "20,000",
            15,
        ],
        [],  # blank row is skipped
        [
            "شربت سرفه",
            None,
            None,
            "   ",
            None,
            None,
            None,
            None,
            100.0,
            None,
            None,
        ],
    ]
    response = upload_products(client, make_workbook(rows), "products.XLSX")
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"imported_count": 2}

    products = {item["name"]: item for item in client.get("/api/v1/products").json()}
    assert set(products) == {"استامینوفن ۵۰۰", "شربت سرفه"}
    first = products["استامینوفن ۵۰۰"]
    assert first["generic_name"] == "Paracetamol"
    assert first["barcode"] == "12345678"
    assert first["category"] == "قرص"
    assert first["company"] == "شرکت الف"
    assert first["packaging"] == "جعبه"
    assert first["unit"] == "عدد"
    assert first["shelf_location"] == "قفسه A"
    assert first["purchase_price_irr"] == 125_000
    assert first["selling_price_irr"] == 200_000
    assert first["reorder_point"] == 15
    assert first["is_archived"] is False
    second = products["شربت سرفه"]
    assert second["generic_name"] is None
    assert second["barcode"] is None
    assert second["category"] is None
    assert second["unit"] == "عدد"
    assert second["purchase_price_irr"] == 1_000
    assert second["selling_price_irr"] is None
    assert second["reorder_point"] == 0

    db.expire_all()
    saved = db.scalars(select(Product).where(Product.name == "استامینوفن ۵۰۰")).one()
    assert saved.pharmacy_id == UUID(owner["pharmacy"]["id"])
    assert str(owner["pharmacy"]["id"]) not in str(response.json())


def test_import_products_accepts_reordered_and_letter_variant_headers(
    client: TestClient,
) -> None:
    register_pharmacy(client)
    header_by_field = {field: header for header, field in PRODUCT_IMPORT_COLUMNS}
    order = [
        "reorder_point",
        "name",
        "unit",
        "barcode",
        "selling_price_toman",
        "generic_name",
        "category",
        "purchase_price_toman",
        "company",
        "packaging",
        "shelf_location",
    ]
    headers = [header_by_field[field] for field in order]
    headers = [
        "  نام ژنريک  " if header == "نام ژنریک" else ("دسته بندي" if header == "دسته‌بندی" else header)
        for header in headers
    ]
    values = {
        "reorder_point": "7",
        "name": "داروی آزمایشی",
        "unit": "جعبه",
        "barcode": "00123-4567",
        "selling_price_toman": "۱٬۵۰۰",
        "generic_name": "ژنریک",
        "category": "دسته",
        "purchase_price_toman": "1,200",
        "company": "شرکت",
        "packaging": "بسته",
        "shelf_location": "قفسه",
    }
    workbook = make_workbook([[values[field] for field in order]], headers=headers)
    response = upload_products(client, workbook)
    assert response.status_code == 201, response.text
    assert response.json() == {"imported_count": 1}

    product = client.get("/api/v1/products").json()[0]
    assert product["name"] == "داروی آزمایشی"
    assert product["generic_name"] == "ژنریک"
    assert product["barcode"] == "001234567"
    assert product["unit"] == "جعبه"
    assert product["reorder_point"] == 7
    assert product["purchase_price_irr"] == 12_000
    assert product["selling_price_irr"] == 15_000

    duplicate_header = list(TEMPLATE_HEADERS)
    duplicate_header.append("نام محصول")
    duplicate = upload_products(client, make_workbook([[ "داروی دیگر" ] + [None] * 10 ], headers=duplicate_header))
    assert duplicate.status_code == 422
    assert "سرستون‌های فایل با قالب ورود محصولات مطابقت ندارند" in duplicate.json()["detail"]
    missing_column = upload_products(
        client, make_workbook([["داروی دیگر"]], headers=TEMPLATE_HEADERS[:-1])
    )
    assert missing_column.status_code == 422
    assert "سرستون‌های فایل با قالب ورود محصولات مطابقت ندارند" in missing_column.json()["detail"]
    assert len(client.get("/api/v1/products").json()) == 1


def test_import_products_validates_rows_atomically_with_persian_details(
    client: TestClient,
) -> None:
    register_pharmacy(client)
    valid = ["داروی معتبر", None, None, None, None, None, None, None, 1_000, None, 0]
    invalid = [
        "ا",
        None,
        "12",
        None,
        None,
        None,
        None,
        None,
        "12.5",
        -5,
        -1,
    ]
    response = upload_products(client, make_workbook([valid, invalid]))
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "ردیف ۳:" in detail
    assert "نام محصول باید حداقل ۲ نویسه باشد." in detail
    assert "بارکد باید بین ۴ تا ۶۴ رقم باشد." in detail
    assert "قیمت خرید (تومان) باید عدد صحیح غیرمنفی تا ۱۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد." in detail
    assert "قیمت فروش (تومان) باید عدد صحیح غیرمنفی تا ۱۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد." in detail
    assert "نقطه سفارش باید عدد صحیح بین ۰ تا ۱٬۰۰۰٬۰۰۰ باشد." in detail
    assert client.get("/api/v1/products").json() == []

    fixed = [
        "داروی معتبر",
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        1_000,
        None,
        0,
    ]
    fixed_invalid_row = [
        "داروی دوم",
        None,
        "12345",
        None,
        None,
        None,
        None,
        None,
        "۲۰۰۰",
        "3,000",
        4,
    ]
    success = upload_products(client, make_workbook([fixed, fixed_invalid_row]))
    assert success.status_code == 201, success.text
    assert success.json() == {"imported_count": 2}
    products = {item["name"]: item for item in client.get("/api/v1/products").json()}
    assert set(products) == {"داروی معتبر", "داروی دوم"}
    assert products["داروی معتبر"]["purchase_price_irr"] == 10_000
    assert products["داروی معتبر"]["reorder_point"] == 0
    assert products["داروی دوم"]["barcode"] == "12345"
    assert products["داروی دوم"]["purchase_price_irr"] == 20_000
    assert products["داروی دوم"]["selling_price_irr"] == 30_000


def test_import_products_reports_repeated_and_existing_barcodes(
    client: TestClient,
) -> None:
    register_pharmacy(client)
    row = lambda name, barcode: [name, None, barcode, None, None, None, None, None, None, None, None]

    duplicate_file = upload_products(
        client,
        make_workbook([row("داروی اول", "12345"), row("داروی دوم", "۱۲۳۴۵")]),
    )
    assert duplicate_file.status_code == 422
    detail = duplicate_file.json()["detail"]
    assert "ردیف ۳: این بارکد در ردیف ۲ نیز تکرار شده است." in detail
    assert client.get("/api/v1/products").json() == []

    first = upload_products(client, make_workbook([row("داروی اول", "99999")]))
    assert first.status_code == 201, first.text
    assert first.json() == {"imported_count": 1}
    first_product = client.get("/api/v1/products").json()[0]
    assert first_product["barcode"] == "99999"

    existing = upload_products(
        client, make_workbook([row("داروی جدید", "999-99")])
    )
    assert existing.status_code == 422
    assert existing.json()["detail"] == "ردیف ۲: این بارکد قبلاً در این داروخانه ثبت شده است."
    assert len(client.get("/api/v1/products").json()) == 1

    assert (
        client.patch(
            f"/api/v1/products/{first_product['id']}", json={"is_archived": True}
        ).status_code
        == 200
    )
    existing_archived = upload_products(
        client, make_workbook([row("داروی جدید", "99999")])
    )
    assert existing_archived.status_code == 422
    assert "قبلاً در این داروخانه ثبت شده است" in existing_archived.json()["detail"]
    assert client.get("/api/v1/products").json() == []
    assert len(client.get("/api/v1/products", params={"status": "archived"}).json()) == 1


def test_import_products_rejects_bad_files_headers_and_limits(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    valid_row = ["داروی معتبر"]

    wrong_extension = upload_products(client, b"anything", "products.csv")
    assert wrong_extension.status_code == 422
    assert "فقط فایل اکسل با پسوند xlsx" in wrong_extension.json()["detail"]

    empty = upload_products(client, b"", "products.xlsx")
    assert empty.status_code == 422
    assert empty.json()["detail"] == "فایل اکسل خالی است."

    too_large = upload_products(client, b"x" * (MAX_IMPORT_FILE_BYTES + 1), "products.xlsx")
    assert too_large.status_code == 413
    assert too_large.json()["detail"] == "حجم فایل اکسل حداکثر ۲ مگابایت است."

    corrupt = upload_products(client, b"this is not an xlsx file", "products.xlsx")
    assert corrupt.status_code == 422
    assert "فایل اکسل معتبر نیست" in corrupt.json()["detail"]

    bad_header = upload_products(
        client, make_workbook([valid_row], headers=["نام محصول", "بارکد"])
    )
    assert bad_header.status_code == 422
    assert "سرستون‌های فایل با قالب ورود محصولات مطابقت ندارند" in bad_header.json()["detail"]

    no_rows = upload_products(client, make_workbook([]))
    assert no_rows.status_code == 422
    assert no_rows.json()["detail"] == "فایل هیچ ردیف داده‌ای برای ورود ندارد."

    too_many_rows = upload_products(
        client,
        make_workbook([[f"داروی {index}"] for index in range(MAX_IMPORT_PRODUCTS + 1)]),
    )
    assert too_many_rows.status_code == 422
    assert too_many_rows.json()["detail"] == "حداکثر ۵۰۰ محصول در هر فایل قابل ورود است."

    # A real sheet named "محصولات" is preferred over the first sheet.
    workbook = Workbook()
    workbook.active.title = "دیگر"
    workbook.active.append(["not", "a", "template"])
    sheet = workbook.create_sheet("محصولات")
    sheet.append(TEMPLATE_HEADERS)
    sheet.append(valid_row + [None] * 10)
    buffer = BytesIO()
    workbook.save(buffer)
    sheet_choice = upload_products(client, buffer.getvalue())
    assert sheet_choice.status_code == 201, sheet_choice.text
    assert sheet_choice.json() == {"imported_count": 1}

    # ZIP compression bombs and archives with too many entries are rejected
    # before openpyxl parses any XML.
    bomb_buffer = BytesIO()
    with zipfile.ZipFile(
        bomb_buffer, "w", compression=zipfile.ZIP_DEFLATED
    ) as archive:
        archive.writestr("big.xml", b"\0" * (MAX_IMPORT_UNCOMPRESSED_BYTES + 1024))
    assert len(bomb_buffer.getvalue()) < MAX_IMPORT_FILE_BYTES
    bomb = upload_products(client, bomb_buffer.getvalue())
    assert bomb.status_code == 422
    assert "فایل اکسل معتبر نیست" in bomb.json()["detail"]

    entries_buffer = BytesIO()
    with zipfile.ZipFile(entries_buffer, "w") as archive:
        for index in range(MAX_IMPORT_ARCHIVE_ENTRIES + 1):
            archive.writestr(f"entry-{index}.txt", b"x")
    entries = upload_products(client, entries_buffer.getvalue())
    assert entries.status_code == 422
    assert "فایل اکسل معتبر نیست" in entries.json()["detail"]

    db.expire_all()
    assert len(db.scalars(select(Product)).all()) == 1


def test_import_products_enforces_field_boundaries_and_formula_safety(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client)
    valid_row: list[object] = [
        "ن" * 200,
        "ژ" * 200,
        "12" * 32,
        "د" * 100,
        "ش" * 150,
        "ب" * 100,
        "و" * 30,
        "ق" * 100,
        "۱۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰",
        MAX_TOMAN_PRICE,
        MAX_REORDER_POINT,
    ]
    invalid_row: list[object] = [
        "ن" * 201,
        "ژ" * 201,
        "1" * 65,
        "د" * 101,
        "ش" * 151,
        "ب" * 101,
        "و" * 31,
        "ق" * 101,
        -1,
        MAX_TOMAN_PRICE + 1,
        MAX_REORDER_POINT + 1,
    ]
    response = upload_products(client, make_workbook([valid_row, invalid_row]))
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert "نام محصول حداکثر ۲۰۰ نویسه است." in detail
    assert "نام ژنریک حداکثر ۲۰۰ نویسه است." in detail
    assert "بارکد باید بین ۴ تا ۶۴ رقم باشد." in detail
    assert "دسته‌بندی حداکثر ۱۰۰ نویسه است." in detail
    assert "شرکت سازنده حداکثر ۱۵۰ نویسه است." in detail
    assert "بسته‌بندی حداکثر ۱۰۰ نویسه است." in detail
    assert "واحد حداکثر ۳۰ نویسه است." in detail
    assert "مکان قفسه حداکثر ۱۰۰ نویسه است." in detail
    assert "قیمت خرید (تومان) باید عدد صحیح غیرمنفی تا ۱۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد." in detail
    assert "قیمت فروش (تومان) باید عدد صحیح غیرمنفی تا ۱۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد." in detail
    assert "نقطه سفارش باید عدد صحیح بین ۰ تا ۱٬۰۰۰٬۰۰۰ باشد." in detail
    assert db.scalars(select(Product)).all() == []

    accepted = upload_products(client, make_workbook([valid_row]))
    assert accepted.status_code == 201, accepted.text
    assert accepted.json() == {"imported_count": 1}
    db.expire_all()
    saved = db.scalars(select(Product)).one()
    assert saved.name == valid_row[0]
    assert saved.generic_name == valid_row[1]
    assert saved.barcode == valid_row[2]
    assert saved.category == valid_row[3]
    assert saved.company == valid_row[4]
    assert saved.packaging == valid_row[5]
    assert saved.unit == valid_row[6]
    assert saved.shelf_location == valid_row[7]
    assert saved.purchase_price_irr == MAX_TOMAN_PRICE * 10
    assert saved.selling_price_irr == MAX_TOMAN_PRICE * 10
    assert saved.reorder_point == MAX_REORDER_POINT

    # Formula-looking cells are never evaluated during import. With data_only
    # loading, an unevaluated formula row has no cached values, is treated as
    # blank, and cannot create a product.
    formula_workbook = Workbook()
    formula_sheet = formula_workbook.active
    formula_sheet.title = "محصولات"
    formula_sheet.append(TEMPLATE_HEADERS)
    formula_sheet.append(["=1+1", None, None, None, None, None, None, None, None, None, None])
    buffer = BytesIO()
    formula_workbook.save(buffer)
    formula_response = upload_products(client, buffer.getvalue())
    assert formula_response.status_code == 422
    assert formula_response.json()["detail"] == "فایل هیچ ردیف داده‌ای برای ورود ندارد."
    assert len(db.scalars(select(Product)).all()) == 1

    # Lists of 21+ row errors are truncated with a visible notice.
    truncated_rows = [[f"ا"] for _ in range(21)]
    truncated = upload_products(client, make_workbook(truncated_rows))
    assert truncated.status_code == 422
    lines = truncated.json()["detail"].split("\n")
    assert len(lines) == 21
    assert lines[-1] == "ممکن است خطاهای بیشتری نیز در فایل وجود داشته باشد."
    assert lines[0].startswith("ردیف ۲:")


# ---------------------------------------------------------------------------
# Roles, authentication, CSRF, and tenant isolation
# ---------------------------------------------------------------------------


def test_report_roles_authentication_and_csrf(client: TestClient, db: Session) -> None:
    owner = register_pharmacy(client)
    product = create_product(client)
    receive_ok(client, product["id"], batch_number="ROLE-1", expiry_date=future(20), quantity=3)
    manager_data = create_staff(
        client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager"
    )
    create_staff(
        client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee"
    )
    distributor = User(
        pharmacy_id=UUID(owner["pharmacy"]["id"]),
        full_name="نماینده پخش",
        mobile_number=DISTRIBUTOR_MOBILE,
        password_hash=hash_password(STAFF_PASSWORD),
        role=UserRole.DISTRIBUTOR,
        is_active=True,
    )
    db.add(distributor)
    db.commit()

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as distributor_client,
        TestClient(app) as anonymous_client,
    ):
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(distributor_client, DISTRIBUTOR_MOBILE, STAFF_PASSWORD).status_code == 200

        get_paths = [
            "/api/v1/inventory/alerts",
            "/api/v1/reports/valuation",
            "/api/v1/reports/movements",
            "/api/v1/reports/export/valuation.xlsx",
            "/api/v1/reports/export/batches.xlsx",
            "/api/v1/reports/export/movements.xlsx",
            "/api/v1/reports/import/products/template.xlsx",
        ]
        for path in get_paths:
            assert client.get(path).status_code == 200, path
            assert manager_client.get(path).status_code == 200, path
            expected_employee = 200 if path == "/api/v1/inventory/alerts" else 403
            employee_response = employee_client.get(path)
            assert employee_response.status_code == expected_employee, path
            if expected_employee == 403:
                assert employee_response.json()["detail"] == "شما به این بخش دسترسی ندارید."
            distributor_response = distributor_client.get(path)
            assert distributor_response.status_code == 403, path
            assert distributor_response.json()["detail"] == "شما به این بخش دسترسی ندارید."
            assert anonymous_client.get(path).status_code == 401, path

        def workbook_for(name: str, barcode: str) -> bytes:
            return make_workbook(
                [[name, None, barcode, None, None, None, None, None, None, None, None]]
            )

        assert upload_products(employee_client, workbook_for("کارمند", "30000001")).status_code == 403
        assert upload_products(distributor_client, workbook_for("نماینده", "30000002")).status_code == 403
        assert upload_products(anonymous_client, workbook_for("ناشناس", "30000003")).status_code == 401
        assert [item["name"] for item in client.get("/api/v1/products").json()] == [product["name"]]

        manager_import = upload_products(
            manager_client, workbook_for("ورود مدیر", "30000004")
        )
        assert manager_import.status_code == 201, manager_import.text
        assert manager_import.json() == {"imported_count": 1}

        owner_import = upload_products(client, workbook_for("ورود مالک", "30000005"))
        assert owner_import.status_code == 201, owner_import.text
        assert owner_import.json() == {"imported_count": 1}

        csrf = client.post(
            "/api/v1/reports/import/products",
            headers={"Origin": "https://evil.example"},
            files={"file": ("products.xlsx", workbook_for("بین‌سایتی", "30000006"), XLSX_MEDIA_TYPE)},
        )
        assert csrf.status_code == 403

        employee_alert = employee_client.get("/api/v1/inventory/alerts")
        assert employee_alert.status_code == 200
        assert "low_stock" in employee_alert.json()

    assert manager_data["role"] == "manager"
    names = {item["name"] for item in client.get("/api/v1/products").json()}
    assert names == {"استامینوفن ۵۰۰", "ورود مدیر", "ورود مالک"}


def test_reports_and_exports_are_isolated_between_pharmacies(
    client: TestClient,
) -> None:
    owner_a = register_pharmacy(client)
    product_a = create_product(
        client, name="محصول داروخانه الف", barcode="40000001", purchase_price_irr=10_000, reorder_point=5
    )
    receive_ok(client, product_a["id"], batch_number="A-1", expiry_date=future(30), quantity=2)
    imported_a = upload_products(
        client,
        make_workbook(
            [["داروی واردشده الف", None, "50000001", None, None, None, None, None, 500, None, 0]]
        ),
    )
    assert imported_a.status_code == 201, imported_a.text

    with TestClient(app) as client_b:
        owner_b = register_pharmacy(
            client_b,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        product_b = create_product(
            client_b,
            name="محصول داروخانه ب",
            barcode="40000001",
            purchase_price_irr=20_000,
            reorder_point=2,
        )
        receive_ok(client_b, product_b["id"], batch_number="B-1", expiry_date=future(40), quantity=1)
        imported_b = upload_products(
            client_b,
            make_workbook(
                [["داروی واردشده ب", None, "50000001", None, None, None, None, None, 700, None, 0]]
            ),
        )
        assert imported_b.status_code == 201, imported_b.text

        alerts_b = client_b.get(
            "/api/v1/inventory/alerts", params={"pharmacy_id": owner_a["pharmacy"]["id"]}
        ).json()
        alerts_a = client.get(
            "/api/v1/inventory/alerts", params={"pharmacy_id": owner_b["pharmacy"]["id"]}
        ).json()
        assert [item["product_id"] for item in alerts_b["low_stock"]] == [product_b["id"]]
        assert [item["product_id"] for item in alerts_b["near_expiry"]] == [product_b["id"]]
        assert alerts_b["expired"] == []
        assert [item["product_id"] for item in alerts_a["low_stock"]] == [product_a["id"]]
        assert len(alerts_a["low_stock"]) == 1
        assert len(alerts_a["near_expiry"]) == 1
        assert alerts_a["near_expiry"][0]["product_name"] == "محصول داروخانه الف"

        valuation_b = client_b.get(
            "/api/v1/reports/valuation", params={"pharmacy_id": owner_a["pharmacy"]["id"]}
        ).json()
        assert [row["product_id"] for row in valuation_b["rows"]] == [product_b["id"]]
        assert valuation_b["totals"]["product_count"] == 1
        assert valuation_b["totals"]["inventory_value_irr"] == 20_000
        assert valuation_b["totals"]["unpriced_products"] == 0

        movements_b = client_b.get("/api/v1/reports/movements").json()
        assert len(movements_b["rows"]) == 1
        assert movements_b["rows"][0]["product_id"] == product_b["id"]
        assert movements_b["rows"][0]["product_name"] == "محصول داروخانه ب"
        movements_a = client.get("/api/v1/reports/movements").json()
        assert len(movements_a["rows"]) == 1
        assert movements_a["rows"][0]["product_id"] == product_a["id"]

        pdf = lambda content: load_workbook(BytesIO(content))
        valuation_book = pdf(client_b.get("/api/v1/reports/export/valuation.xlsx").content)
        names = [row[0] for row in sheet_rows(valuation_book["ارزش موجودی"])[1:]]
        assert names == ["محصول داروخانه ب"]

        batches_book = pdf(client_b.get("/api/v1/reports/export/batches.xlsx").content)
        batch_numbers = [row[2] for row in sheet_rows(batches_book["بچ‌های موجودی"])[1:]]
        assert batch_numbers == ["B-1"]

        other_product_batches = client_b.get(
            "/api/v1/reports/export/batches.xlsx",
            params={"product_id": product_a["id"], "status": "all"},
        )
        assert other_product_batches.status_code == 200
        assert len(sheet_rows(pdf(other_product_batches.content)["بچ‌های موجودی"])) == 1

        b_products = client_b.get("/api/v1/products").json()
        assert {item["name"] for item in b_products} == {"محصول داروخانه ب", "داروی واردشده ب"}
        a_products = client.get("/api/v1/products").json()
        assert {item["name"] for item in a_products} == {"محصول داروخانه الف", "داروی واردشده الف"}
