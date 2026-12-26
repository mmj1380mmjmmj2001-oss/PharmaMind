"""Tests for M4 inventory batches, expiry dates, stock operations, and isolation."""

from datetime import date, timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.inventory import MAX_STOCK_QUANTITY, NEAR_EXPIRY_DAYS
from app.core.security import hash_password
from app.main import app
from app.models import (
    InventoryBatch,
    MovementType,
    Product,
    StockMovement,
    User,
    UserRole,
)
from app.services.inventory_service import today_in_tehran

OWNER_PASSWORD = "OwnerPass123"
STAFF_PASSWORD = "StaffPass123"
OWNER_A_MOBILE = "09130000001"
OWNER_B_MOBILE = "09130000002"
MANAGER_MOBILE = "09131112233"
EMPLOYEE_MOBILE = "09131112244"
DISTRIBUTOR_MOBILE = "09131112255"


def register_pharmacy(
    client: TestClient,
    *,
    pharmacy_name: str,
    owner_full_name: str,
    mobile_number: str,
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


def register_owner_a(client: TestClient) -> dict:
    return register_pharmacy(
        client,
        pharmacy_name="داروخانه سلامت",
        owner_full_name="سارا محمدی",
        mobile_number=OWNER_A_MOBILE,
    )


def register_owner_b(client: TestClient) -> dict:
    return register_pharmacy(
        client,
        pharmacy_name="داروخانه مهر",
        owner_full_name="علی رضایی",
        mobile_number=OWNER_B_MOBILE,
    )


def log_in(client: TestClient, mobile_number: str, password: str):
    return client.post(
        "/api/v1/auth/login",
        json={"mobile_number": mobile_number, "password": password},
    )


def create_staff(
    client: TestClient,
    *,
    full_name: str,
    mobile_number: str,
    role: str,
) -> dict:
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
        "barcode": "62612345678",
        "category": "قرص",
        "company": "داروسازی ایران",
        "packaging": "جعبه ۲۰ عددی",
        "unit": "عدد",
        "shelf_location": "قفسه A-2",
        "purchase_price_irr": 85000,
        "selling_price_irr": 125000,
        "reorder_point": 10,
        **overrides,
    }


def create_product(client: TestClient, **overrides: object) -> dict:
    response = client.post("/api/v1/products", json=product_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def receive_stock(
    client: TestClient,
    product_id: str,
    *,
    batch_number: str = "LOT-100",
    expiry_date: date | None = None,
    quantity: int = 20,
    note: str | None = None,
):
    expiry = expiry_date or (today_in_tehran() + timedelta(days=180))
    payload: dict[str, object] = {
        "product_id": product_id,
        "batch_number": batch_number,
        "expiry_date": expiry.isoformat(),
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


def future(days: int) -> date:
    return today_in_tehran() + timedelta(days=days)


def test_owner_receives_stock_into_new_and_existing_batches(client: TestClient, db: Session) -> None:
    owner = register_owner_a(client)
    first_product = create_product(client)
    second_product = create_product(
        client,
        name="شربت سرفه",
        generic_name="Dextromethorphan",
        barcode=None,
        unit="شیشه",
        purchase_price_irr=None,
        reorder_point=0,
    )

    receipt = receive_stock(
        client,
        first_product["id"],
        batch_number="  بچ ۱۲۳  ",
        expiry_date=future(180),
        quantity=20,
        note="  فاکتور ۱  ",
    )
    assert receipt.status_code == 201, receipt.text
    assert receipt.headers["cache-control"] == "no-store"
    body = receipt.json()
    batch = body["batch"]
    movement = body["movement"]

    assert batch["product_id"] == first_product["id"]
    assert batch["product_name"] == "استامینوفن ۵۰۰"
    assert batch["product_generic_name"] == "Paracetamol"
    assert batch["product_unit"] == "عدد"
    assert batch["product_is_archived"] is False
    assert batch["batch_number"] == "بچ 123"
    assert batch["expiry_date"] == future(180).isoformat()
    assert batch["quantity_on_hand"] == 20
    assert batch["expiry_status"] == "valid"
    assert batch["days_until_expiry"] == 180
    assert batch["created_at"]
    assert batch["updated_at"]
    assert "pharmacy_id" not in batch

    assert movement["batch_id"] == batch["id"]
    assert movement["product_id"] == first_product["id"]
    assert movement["product_name"] == "استامینوفن ۵۰۰"
    assert movement["product_unit"] == "عدد"
    assert movement["batch_number"] == "بچ 123"
    assert movement["expiry_date"] == future(180).isoformat()
    assert movement["movement_type"] == "receipt"
    assert movement["quantity_delta"] == 20
    assert movement["quantity_after"] == 20
    assert movement["note"] == "فاکتور ۱"
    assert movement["performed_by_name"] == owner["full_name"]
    assert movement["performed_by_role"] == "owner"
    assert movement["created_at"]
    assert "pharmacy_id" not in movement
    assert "performed_by_user_id" not in movement
    assert "password" not in movement

    second_receipt = receive_ok(
        client,
        first_product["id"],
        batch_number="بچ 123",
        expiry_date=future(180),
        quantity=5,
        note=None,
    )
    assert second_receipt["batch"]["id"] == batch["id"]
    assert second_receipt["batch"]["quantity_on_hand"] == 25
    assert second_receipt["movement"]["quantity_delta"] == 5
    assert second_receipt["movement"]["quantity_after"] == 25
    assert second_receipt["movement"]["note"] is None

    near = receive_ok(
        client,
        first_product["id"],
        batch_number="LOT-NEAR",
        expiry_date=future(10),
        quantity=8,
    )
    assert near["batch"]["expiry_status"] == "expiring_soon"
    assert near["batch"]["days_until_expiry"] == 10

    other = receive_ok(
        client,
        second_product["id"],
        batch_number="LOT-OTHER",
        expiry_date=future(300),
        quantity=3,
        note="دریافت اولیه",
    )
    assert other["batch"]["product_unit"] == "شیشه"

    listing = client.get("/api/v1/inventory/batches")
    assert listing.status_code == 200
    assert listing.headers["cache-control"] == "no-store"
    batches = listing.json()
    assert [item["id"] for item in batches] == [
        near["batch"]["id"],
        batch["id"],
        other["batch"]["id"],
    ]
    assert all("pharmacy_id" not in item for item in batches)

    db.expire_all()
    saved_batches = db.scalars(
        select(InventoryBatch).order_by(InventoryBatch.batch_number)
    ).all()
    assert len(saved_batches) == 3
    assert all(row.pharmacy_id == UUID(owner["pharmacy"]["id"]) for row in saved_batches)
    saved_first = next(row for row in saved_batches if row.id == UUID(batch["id"]))
    assert saved_first.quantity_on_hand == 25
    assert saved_first.expiry_date == future(180)

    saved_movements = db.scalars(select(StockMovement)).all()
    assert len(saved_movements) == 4
    assert {row.movement_type for row in saved_movements} == {MovementType.RECEIPT}
    assert all(row.performed_by_user_id == UUID(owner["id"]) for row in saved_movements)
    assert all(row.pharmacy_id == UUID(owner["pharmacy"]["id"]) for row in saved_movements)


def test_receipt_and_operation_validation(client: TestClient, db: Session) -> None:
    register_owner_a(client)
    product = create_product(client)

    receive_ok(client, product["id"], quantity=10)
    assert len(db.scalars(select(InventoryBatch)).all()) == 1
    assert len(db.scalars(select(StockMovement)).all()) == 1

    invalid_receipts: list[dict[str, object]] = [
        {"batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": 1},
        {"product_id": "not-a-uuid", "batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": 1},
        {"product_id": product["id"], "batch_number": "   ", "expiry_date": future(30).isoformat(), "quantity": 1},
        {"product_id": product["id"], "batch_number": "x" * 101, "expiry_date": future(30).isoformat(), "quantity": 1},
        {"product_id": product["id"], "batch_number": "X", "expiry_date": "1407/06/15", "quantity": 1},
        {"product_id": product["id"], "batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": 0},
        {"product_id": product["id"], "batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": -1},
        {"product_id": product["id"], "batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": 1.5},
        {"product_id": product["id"], "batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": MAX_STOCK_QUANTITY + 1},
        {"product_id": product["id"], "batch_number": "X", "expiry_date": future(30).isoformat(), "quantity": 1, "note": "ن" * 501},
    ]
    for payload in invalid_receipts:
        response = client.post("/api/v1/inventory/receipts", json=payload)
        assert response.status_code == 422, (payload, response.text)

    expired = receive_stock(client, product["id"], batch_number="X", expiry_date=future(-1))
    assert expired.status_code == 422
    assert "انقضا" in expired.json()["detail"]

    db.expire_all()
    batches = db.scalars(select(InventoryBatch)).all()
    assert len(batches) == 1
    batch_id = str(batches[0].id)
    assert len(db.scalars(select(StockMovement)).all()) == 1

    invalid_counts: list[dict[str, object]] = [
        {},
        {"counted_quantity": -1},
        {"counted_quantity": 1.5},
        {"counted_quantity": MAX_STOCK_QUANTITY + 1},
        {"counted_quantity": 5, "note": "ن" * 501},
    ]
    for payload in invalid_counts:
        response = client.post(
            f"/api/v1/inventory/batches/{batch_id}/count",
            json=payload,
        )
        assert response.status_code == 422, (payload, response.text)

    invalid_adjustments: list[dict[str, object]] = [
        {"quantity_delta": 0, "note": "اصلاح"},
        {"quantity_delta": 5},
        {"quantity_delta": 5, "note": "   "},
        {"quantity_delta": 5, "note": "ک"},
        {"quantity_delta": 5, "note": "د" * 501},
        {"quantity_delta": 1.5, "note": "اصلاح"},
        {"quantity_delta": MAX_STOCK_QUANTITY + 1, "note": "اصلاح"},
        {"quantity_delta": -MAX_STOCK_QUANTITY - 1, "note": "اصلاح"},
    ]
    for payload in invalid_adjustments:
        response = client.post(
            f"/api/v1/inventory/batches/{batch_id}/adjustments",
            json=payload,
        )
        assert response.status_code == 422, (payload, response.text)

    assert client.post("/api/v1/inventory/batches/not-a-uuid/count", json={"counted_quantity": 1}).status_code == 422

    db.expire_all()
    unchanged = db.scalars(select(InventoryBatch)).one()
    assert unchanged.quantity_on_hand == 10
    assert len(db.scalars(select(StockMovement)).all()) == 1


def test_duplicate_batches_archived_products_and_cross_pharmacy_isolation(
    client: TestClient, db: Session
) -> None:
    owner_a = register_owner_a(client)
    active_product = create_product(client)
    archived_product = create_product(
        client,
        name="محصول بایگانی",
        barcode="11112222",
        generic_name=None,
    )
    assert (
        client.patch(
            f"/api/v1/products/{archived_product['id']}",
            json={"is_archived": True},
        ).status_code
        == 200
    )
    other_active = create_product(
        client,
        name="محصول دیگر",
        barcode="33334444",
        generic_name=None,
    )

    first = receive_ok(
        client,
        active_product["id"],
        batch_number="LOT-1",
        expiry_date=future(180),
        quantity=10,
    )
    duplicate = receive_stock(
        client,
        active_product["id"],
        batch_number="LOT-1",
        expiry_date=future(181),
        quantity=4,
    )
    assert duplicate.status_code == 409
    assert "شماره بچ" in duplicate.json()["detail"]
    assert "تاریخ انقضا" in duplicate.json()["detail"]

    archived_attempt = receive_stock(
        client,
        archived_product["id"],
        batch_number="LOT-ARCHIVED",
        expiry_date=future(180),
        quantity=3,
    )
    assert archived_attempt.status_code == 409
    assert "بایگانی" in archived_attempt.json()["detail"]

    same_number_other_product = receive_stock(
        client,
        other_active["id"],
        batch_number="LOT-1",
        expiry_date=future(180),
        quantity=2,
    )
    assert same_number_other_product.status_code == 201, same_number_other_product.text

    db.expire_all()
    first_batch = db.scalars(
        select(InventoryBatch).where(InventoryBatch.id == UUID(first["batch"]["id"]))
    ).one()
    assert first_batch.quantity_on_hand == 10
    assert first_batch.pharmacy_id == UUID(owner_a["pharmacy"]["id"])
    assert len(db.scalars(select(InventoryBatch)).all()) == 2
    assert len(db.scalars(select(StockMovement)).all()) == 2

    assert client.post("/api/v1/auth/logout").status_code == 204
    owner_b = register_owner_b(client)
    assert owner_b["pharmacy"]["id"] != owner_a["pharmacy"]["id"]

    assert client.get("/api/v1/inventory/batches").json() == []
    assert client.get("/api/v1/inventory/movements").json() == []
    summary = client.get("/api/v1/inventory/summary")
    assert summary.status_code == 200
    assert summary.json()["in_stock_batches"] == 0
    assert summary.json()["inventory_value_irr"] == 0

    foreign_receipt = receive_stock(
        client,
        active_product["id"],
        batch_number="LOT-FOREIGN",
        expiry_date=future(180),
        quantity=5,
        note="نباید ثبت شود",
    )
    assert foreign_receipt.status_code == 404
    assert foreign_receipt.json()["detail"] == "محصول مورد نظر پیدا نشد."

    foreign_count = client.post(
        f"/api/v1/inventory/batches/{first['batch']['id']}/count",
        json={"counted_quantity": 1},
    )
    assert foreign_count.status_code == 404
    assert foreign_count.json()["detail"] == "بچ مورد نظر پیدا نشد."

    foreign_adjustment = client.post(
        f"/api/v1/inventory/batches/{first['batch']['id']}/adjustments",
        json={"quantity_delta": -9, "note": "اصلاح غیرمجاز"},
    )
    assert foreign_adjustment.status_code == 404
    assert foreign_adjustment.json()["detail"] == "بچ مورد نظر پیدا نشد."

    product_b = create_product(
        client,
        name="محصول داروخانه دوم",
        barcode="55556666",
        generic_name=None,
    )
    own_receipt = receive_stock(
        client,
        product_b["id"],
        batch_number="LOT-1",
        expiry_date=future(180),
        quantity=7,
        note="دریافت داروخانه دوم",
    )
    assert own_receipt.status_code == 201, own_receipt.text
    assert [item["id"] for item in client.get("/api/v1/inventory/batches").json()] == [
        own_receipt.json()["batch"]["id"]
    ]

    db.expire_all()
    batches = db.scalars(
        select(InventoryBatch).where(InventoryBatch.id == UUID(first["batch"]["id"]))
    ).all()
    assert len(batches) == 1
    assert batches[0].quantity_on_hand == 10
    assert batches[0].pharmacy_id == UUID(owner_a["pharmacy"]["id"])
    saved_b = db.scalars(
        select(InventoryBatch).where(
            InventoryBatch.id == UUID(own_receipt.json()["batch"]["id"])
        )
    ).one()
    assert saved_b.pharmacy_id == UUID(owner_b["pharmacy"]["id"])
    assert len(db.scalars(select(StockMovement)).all()) == 3


def test_counts_and_adjustments_append_movements_and_respect_bounds(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)
    product = create_product(client)
    received = receive_ok(
        client,
        product["id"],
        batch_number="LOT-COUNT",
        expiry_date=future(200),
        quantity=20,
        note="دریافت اولیه",
    )
    batch_id = received["batch"]["id"]

    first_count = client.post(
        f"/api/v1/inventory/batches/{batch_id}/count",
        json={"counted_quantity": 18, "note": "شمارش دوره‌ای"},
    )
    assert first_count.status_code == 200, first_count.text
    assert first_count.json()["batch"]["quantity_on_hand"] == 18
    assert first_count.json()["movement"]["movement_type"] == "count"
    assert first_count.json()["movement"]["quantity_delta"] == -2
    assert first_count.json()["movement"]["quantity_after"] == 18
    assert first_count.json()["movement"]["note"] == "شمارش دوره‌ای"

    unchanged_count = client.post(
        f"/api/v1/inventory/batches/{batch_id}/count",
        json={"counted_quantity": 18},
    )
    assert unchanged_count.status_code == 200, unchanged_count.text
    assert unchanged_count.json()["movement"]["movement_type"] == "count"
    assert unchanged_count.json()["movement"]["quantity_delta"] == 0
    assert unchanged_count.json()["movement"]["quantity_after"] == 18
    assert unchanged_count.json()["movement"]["note"] is None

    increased_count = client.post(
        f"/api/v1/inventory/batches/{batch_id}/count",
        json={"counted_quantity": 25},
    )
    assert increased_count.status_code == 200
    assert increased_count.json()["movement"]["quantity_delta"] == 7
    assert increased_count.json()["movement"]["quantity_after"] == 25

    add_adjustment = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": 5, "note": "اصلاح پس از بررسی"},
    )
    assert add_adjustment.status_code == 200, add_adjustment.text
    assert add_adjustment.json()["batch"]["quantity_on_hand"] == 30
    assert add_adjustment.json()["movement"]["movement_type"] == "adjustment"
    assert add_adjustment.json()["movement"]["quantity_delta"] == 5
    assert add_adjustment.json()["movement"]["quantity_after"] == 30

    remove_adjustment = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": -10, "note": "کسر موجودی"},
    )
    assert remove_adjustment.status_code == 200
    assert remove_adjustment.json()["batch"]["quantity_on_hand"] == 20
    assert remove_adjustment.json()["movement"]["quantity_delta"] == -10
    assert remove_adjustment.json()["movement"]["quantity_after"] == 20

    too_much = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": -21, "note": "کاهش بیش از موجودی"},
    )
    assert too_much.status_code == 409
    assert "کافی نیست" in too_much.json()["detail"]

    over_limit = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": MAX_STOCK_QUANTITY, "note": "بیش از سقف"},
    )
    assert over_limit.status_code == 409
    assert "یک میلیون" in over_limit.json()["detail"]

    zero_count = client.post(
        f"/api/v1/inventory/batches/{batch_id}/count",
        json={"counted_quantity": 0, "note": "پایان موجودی"},
    )
    assert zero_count.status_code == 200
    assert zero_count.json()["batch"]["quantity_on_hand"] == 0
    assert zero_count.json()["movement"]["quantity_delta"] == -20
    assert zero_count.json()["movement"]["quantity_after"] == 0

    assert client.get("/api/v1/inventory/batches").json() == []
    all_batches = client.get("/api/v1/inventory/batches", params={"status": "all"}).json()
    assert [item["id"] for item in all_batches] == [batch_id]
    assert all_batches[0]["quantity_on_hand"] == 0

    movements = client.get("/api/v1/inventory/movements").json()
    assert [item["movement_type"] for item in movements] == [
        "count",
        "adjustment",
        "adjustment",
        "count",
        "count",
        "count",
        "receipt",
    ]
    assert [item["quantity_delta"] for item in movements] == [-20, -10, 5, 7, 0, -2, 20]
    assert [item["quantity_after"] for item in movements] == [0, 20, 30, 25, 18, 18, 20]

    db.expire_all()
    saved_batch = db.scalars(select(InventoryBatch)).one()
    assert saved_batch.quantity_on_hand == 0
    saved_movements = db.scalars(select(StockMovement)).all()
    assert len(saved_movements) == 7
    count_zero_rows = sum(
        1
        for row in saved_movements
        if row.movement_type == MovementType.COUNT and row.quantity_delta == 0
    )
    assert count_zero_rows == 1

    # Batches and movements are never edited or deleted through the API.
    assert client.delete(f"/api/v1/inventory/batches/{batch_id}").status_code in (404, 405)
    assert client.patch(f"/api/v1/inventory/batches/{batch_id}", json={}).status_code in (404, 405)
    assert client.post(f"/api/v1/inventory/batches/{batch_id}", json={}).status_code in (404, 405)
    assert client.delete("/api/v1/inventory/movements").status_code == 405
    assert client.patch("/api/v1/inventory/movements", json={}).status_code == 405
    db.expire_all()
    assert len(db.scalars(select(StockMovement)).all()) == 7


def test_inventory_roles_authentication_and_csrf(client: TestClient, db: Session) -> None:
    owner = register_owner_a(client)
    owner_pharmacy_id = UUID(owner["pharmacy"]["id"])
    product = create_product(client)

    blocked_receipt = client.post(
        "/api/v1/inventory/receipts",
        json={
            "product_id": product["id"],
            "batch_number": "LOT-CSRF",
            "expiry_date": future(180).isoformat(),
            "quantity": 5,
        },
        headers={"Origin": "https://evil.example"},
    )
    assert blocked_receipt.status_code == 403
    assert "مبدأ نامعتبر" in blocked_receipt.json()["detail"]
    db.expire_all()
    assert db.scalars(select(InventoryBatch)).all() == []
    assert db.scalars(select(StockMovement)).all() == []

    manager_data = create_staff(
        client,
        full_name="رضا کریمی",
        mobile_number=MANAGER_MOBILE,
        role="manager",
    )
    employee_data = create_staff(
        client,
        full_name="مریم احمدی",
        mobile_number=EMPLOYEE_MOBILE,
        role="employee",
    )
    distributor = User(
        pharmacy_id=owner_pharmacy_id,
        full_name="نماینده پخش",
        mobile_number=DISTRIBUTOR_MOBILE,
        password_hash=hash_password(STAFF_PASSWORD),
        role=UserRole.DISTRIBUTOR,
        is_active=True,
    )
    db.add(distributor)
    db.commit()
    distributor_mobile = distributor.mobile_number

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as distributor_client,
        TestClient(app) as anonymous_client,
    ):
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(distributor_client, distributor_mobile, STAFF_PASSWORD).status_code == 200

        manager_receipt = receive_stock(
            manager_client,
            product["id"],
            batch_number="LOT-STAFF",
            expiry_date=future(180),
            quantity=10,
            note="دریافت مدیر",
        )
        assert manager_receipt.status_code == 201, manager_receipt.text
        batch_id = manager_receipt.json()["batch"]["id"]
        assert manager_receipt.json()["movement"]["performed_by_name"] == manager_data["full_name"]
        assert manager_receipt.json()["movement"]["performed_by_role"] == "manager"

        manager_count = manager_client.post(
            f"/api/v1/inventory/batches/{batch_id}/count",
            json={"counted_quantity": 12, "note": "شمارش مدیر"},
        )
        assert manager_count.status_code == 200, manager_count.text
        assert manager_count.json()["movement"]["performed_by_name"] == manager_data["full_name"]
        assert manager_count.json()["movement"]["performed_by_role"] == "manager"

        manager_adjust = manager_client.post(
            f"/api/v1/inventory/batches/{batch_id}/adjustments",
            json={"quantity_delta": 3, "note": "اصلاح مدیر"},
        )
        assert manager_adjust.status_code == 200
        assert manager_adjust.json()["batch"]["quantity_on_hand"] == 15
        assert manager_adjust.json()["movement"]["performed_by_name"] == manager_data["full_name"]

        assert manager_client.get("/api/v1/inventory/batches").status_code == 200
        assert manager_client.get("/api/v1/inventory/movements").status_code == 200
        assert manager_client.get("/api/v1/inventory/summary").status_code == 200

        employee_list = employee_client.get("/api/v1/inventory/batches")
        assert employee_list.status_code == 200
        assert [item["id"] for item in employee_list.json()] == [batch_id]
        assert employee_client.get("/api/v1/inventory/movements").status_code == 200
        assert employee_client.get("/api/v1/inventory/summary").status_code == 200

        employee_receipt = receive_stock(
            employee_client,
            product["id"],
            batch_number="LOT-EMP",
            expiry_date=future(120),
            quantity=4,
            note="دریافت کارمند",
        )
        assert employee_receipt.status_code == 201, employee_receipt.text
        employee_batch_id = employee_receipt.json()["batch"]["id"]
        assert employee_receipt.json()["movement"]["performed_by_name"] == employee_data["full_name"]
        assert employee_receipt.json()["movement"]["performed_by_role"] == "employee"

        employee_count = employee_client.post(
            f"/api/v1/inventory/batches/{employee_batch_id}/count",
            json={"counted_quantity": 5},
        )
        assert employee_count.status_code == 200, employee_count.text
        assert employee_count.json()["movement"]["performed_by_name"] == employee_data["full_name"]
        assert employee_count.json()["movement"]["performed_by_role"] == "employee"

        employee_adjust = employee_client.post(
            f"/api/v1/inventory/batches/{employee_batch_id}/adjustments",
            json={"quantity_delta": -1, "note": "کسر کارمند"},
        )
        assert employee_adjust.status_code == 200, employee_adjust.text
        assert employee_adjust.json()["batch"]["quantity_on_hand"] == 4
        assert employee_adjust.json()["movement"]["performed_by_role"] == "employee"

        for method, path, payload in (
            ("get", "/api/v1/inventory/batches", None),
            ("get", "/api/v1/inventory/movements", None),
            ("get", "/api/v1/inventory/summary", None),
            ("post", "/api/v1/inventory/receipts", {
                "product_id": product["id"],
                "batch_number": "LOT-DENIED",
                "expiry_date": future(180).isoformat(),
                "quantity": 1,
            }),
            ("post", f"/api/v1/inventory/batches/{batch_id}/count", {"counted_quantity": 1}),
            ("post", f"/api/v1/inventory/batches/{batch_id}/adjustments", {
                "quantity_delta": -1,
                "note": "اصلاح غیرمجاز",
            }),
        ):
            response = getattr(distributor_client, method)(path, json=payload) if payload is not None else getattr(distributor_client, method)(path)
            assert response.status_code == 403, (path, response.text)
            assert response.json()["detail"] == "شما به این بخش دسترسی ندارید."

        for method, path, payload in (
            ("get", "/api/v1/inventory/batches", None),
            ("get", "/api/v1/inventory/movements", None),
            ("get", "/api/v1/inventory/summary", None),
            ("post", "/api/v1/inventory/receipts", {
                "product_id": product["id"],
                "batch_number": "LOT-ANON",
                "expiry_date": future(180).isoformat(),
                "quantity": 1,
            }),
            ("post", f"/api/v1/inventory/batches/{batch_id}/count", {"counted_quantity": 1}),
            ("post", f"/api/v1/inventory/batches/{batch_id}/adjustments", {
                "quantity_delta": -1,
                "note": "اصلاح بدون ورود",
            }),
        ):
            response = getattr(anonymous_client, method)(path, json=payload) if payload is not None else getattr(anonymous_client, method)(path)
            assert response.status_code == 401, (path, response.text)

    db.expire_all()
    batches = db.scalars(select(InventoryBatch).order_by(InventoryBatch.batch_number)).all()
    assert len(batches) == 2
    assert {row.batch_number for row in batches} == {"LOT-STAFF", "LOT-EMP"}
    assert {row.quantity_on_hand for row in batches} == {15, 4}
    assert all(row.pharmacy_id == owner_pharmacy_id for row in batches)
    movements = db.scalars(select(StockMovement)).all()
    assert len(movements) == 6
    assert {row.quantity_after for row in movements if row.movement_type == MovementType.COUNT} == {12, 5}
    assert all(row.performed_by_user_id != UUID(owner["id"]) for row in movements)
    assert all(row.performed_by_user_id != distributor.id for row in movements)


def test_expiry_status_filters_search_and_ordering(client: TestClient, db: Session) -> None:
    register_owner_a(client)

    vitamin_c = create_product(
        client,
        name="ویتامین C 500",
        generic_name="Ascorbic Acid",
        barcode="626000111222",
        category="قرص جوشان",
        company="DarouPakhsh",
        packaging="تیوب ۲۰ عددی",
        unit="تیوب",
        shelf_location="قفسه ۳",
    )
    syrup = create_product(
        client,
        name="شربت سرماخوردگی",
        generic_name="Paracetamol Syrup",
        barcode="626000111333",
        category="شربت",
        company="شرکت البرز",
        packaging="شیشه ۶۰ میلی‌لیتری",
        unit="شیشه",
        shelf_location="یخچال",
    )

    valid_far = receive_ok(
        client,
        vitamin_c["id"],
        batch_number="LOT-۹۹",
        expiry_date=future(200),
        quantity=10,
    )["batch"]
    near_ten = receive_ok(
        client,
        vitamin_c["id"],
        batch_number="LOT-10",
        expiry_date=future(10),
        quantity=5,
    )["batch"]
    near_boundary = receive_ok(
        client,
        syrup["id"],
        batch_number="LOT-7",
        expiry_date=future(NEAR_EXPIRY_DAYS),
        quantity=4,
    )["batch"]
    valid_far_syrup = receive_ok(
        client,
        syrup["id"],
        batch_number="LOT-1",
        expiry_date=future(500),
        quantity=7,
    )["batch"]
    expired = receive_ok(
        client,
        syrup["id"],
        batch_number="LOT-EXP",
        expiry_date=future(50),
        quantity=6,
    )["batch"]
    zero = receive_ok(
        client,
        syrup["id"],
        batch_number="LOT-ZERO",
        expiry_date=future(600),
        quantity=3,
    )["batch"]
    zero_count = client.post(
        f"/api/v1/inventory/batches/{zero['id']}/count",
        json={"counted_quantity": 0},
    )
    assert zero_count.status_code == 200
    set_batch_expiry(db, expired["id"], future(-1))

    def listing(**params: object) -> list[dict]:
        response = client.get("/api/v1/inventory/batches", params=params)
        assert response.status_code == 200, response.text
        return response.json()

    in_stock = listing()
    assert [item["id"] for item in in_stock] == [
        expired["id"],
        near_ten["id"],
        near_boundary["id"],
        valid_far["id"],
        valid_far_syrup["id"],
    ]
    by_id = {item["id"]: item for item in in_stock}
    assert by_id[expired["id"]]["expiry_status"] == "expired"
    assert by_id[expired["id"]]["days_until_expiry"] == -1
    assert by_id[near_ten["id"]]["expiry_status"] == "expiring_soon"
    assert by_id[near_boundary["id"]]["expiry_status"] == "expiring_soon"
    assert by_id[near_boundary["id"]]["days_until_expiry"] == NEAR_EXPIRY_DAYS
    assert by_id[valid_far["id"]]["expiry_status"] == "valid"
    assert by_id[valid_far["id"]]["batch_number"] == "LOT-99"

    assert [item["id"] for item in listing(status="expiring_soon")] == [
        near_ten["id"],
        near_boundary["id"],
    ]
    assert [item["id"] for item in listing(status="expired")] == [expired["id"]]
    assert [item["id"] for item in listing(status="all")] == [
        expired["id"],
        near_ten["id"],
        near_boundary["id"],
        valid_far["id"],
        valid_far_syrup["id"],
        zero["id"],
    ]
    assert client.get("/api/v1/inventory/batches", params={"status": "invalid"}).status_code == 422

    def search(term: str, status: str = "in_stock") -> list[str]:
        return [item["id"] for item in listing(search=term, status=status)]

    assert search("ویتامین") == [near_ten["id"], valid_far["id"]]
    assert search("ascorbic") == [near_ten["id"], valid_far["id"]]
    assert search("Paracetamol") == [
        expired["id"],
        near_boundary["id"],
        valid_far_syrup["id"],
    ]
    assert search("۶۲۶۰۰۰۱۱۱۳۳۳") == [
        expired["id"],
        near_boundary["id"],
        valid_far_syrup["id"],
    ]
    assert search("۶۲۶۰۰۰۱۱۱۳۳۳", "all") == [
        expired["id"],
        near_boundary["id"],
        valid_far_syrup["id"],
        zero["id"],
    ]
    assert search("lot-7") == [near_boundary["id"]]
    assert search("lot-۹۹") == [valid_far["id"]]
    assert search("قفسه ۳") == [near_ten["id"], valid_far["id"]]
    assert search("یخچال") == [expired["id"], near_boundary["id"], valid_far_syrup["id"]]
    assert search("   ") == [item["id"] for item in in_stock]
    assert search("%") == []
    assert search("_") == []
    assert client.get("/api/v1/inventory/batches", params={"search": "x" * 101}).status_code == 422

    product_filtered = listing(product_id=vitamin_c["id"])
    assert [item["id"] for item in product_filtered] == [near_ten["id"], valid_far["id"]]
    assert listing(product_id=vitamin_c["id"], status="expired") == []
    assert listing(product_id=str(uuid4())) == []

    assert all("pharmacy_id" not in item for item in listing(status="all"))


def test_movement_history_filters_limits_and_safe_output(client: TestClient, db: Session) -> None:
    owner = register_owner_a(client)
    first_product = create_product(client)
    second_product = create_product(
        client,
        name="شربت سرفه",
        barcode=None,
        generic_name=None,
        unit="شیشه",
    )

    receipt_one = receive_ok(
        client,
        first_product["id"],
        batch_number="LOT-H1",
        expiry_date=future(180),
        quantity=10,
        note="دریافت اول",
    )
    batch_one = receipt_one["batch"]["id"]
    movement_one = receipt_one["movement"]["id"]

    count = client.post(
        f"/api/v1/inventory/batches/{batch_one}/count",
        json={"counted_quantity": 8, "note": "شمارش"},
    )
    assert count.status_code == 200
    movement_two = count.json()["movement"]["id"]

    adjustment_one = client.post(
        f"/api/v1/inventory/batches/{batch_one}/adjustments",
        json={"quantity_delta": 2, "note": "اصلاح اول"},
    )
    assert adjustment_one.status_code == 200
    movement_three = adjustment_one.json()["movement"]["id"]

    receipt_two = receive_ok(
        client,
        second_product["id"],
        batch_number="LOT-H2",
        expiry_date=future(120),
        quantity=5,
        note="دریافت دوم",
    )
    batch_two = receipt_two["batch"]["id"]
    movement_four = receipt_two["movement"]["id"]

    adjustment_two = client.post(
        f"/api/v1/inventory/batches/{batch_two}/adjustments",
        json={"quantity_delta": -2, "note": "اصلاح دوم"},
    )
    assert adjustment_two.status_code == 200
    movement_five = adjustment_two.json()["movement"]["id"]

    listing = client.get("/api/v1/inventory/movements")
    assert listing.status_code == 200
    assert listing.headers["cache-control"] == "no-store"
    movements = listing.json()
    assert [item["id"] for item in movements] == [
        movement_five,
        movement_four,
        movement_three,
        movement_two,
        movement_one,
    ]
    timestamps = [item["created_at"] for item in movements]
    assert timestamps == sorted(timestamps, reverse=True)

    first = movements[-1]
    assert first["product_id"] == first_product["id"]
    assert first["product_name"] == "استامینوفن ۵۰۰"
    assert first["product_unit"] == "عدد"
    assert first["batch_id"] == batch_one
    assert first["batch_number"] == "LOT-H1"
    assert first["expiry_date"] == future(180).isoformat()
    assert first["movement_type"] == "receipt"
    assert first["quantity_delta"] == 10
    assert first["quantity_after"] == 10
    assert first["note"] == "دریافت اول"
    assert first["performed_by_name"] == owner["full_name"]
    assert first["performed_by_role"] == "owner"
    assert all(
        key not in first
        for key in ("pharmacy_id", "performed_by_user_id", "password", "password_hash")
    )

    def filtered(**params: object) -> list[dict]:
        response = client.get("/api/v1/inventory/movements", params=params)
        assert response.status_code == 200, response.text
        return response.json()

    assert [item["id"] for item in filtered(movement_type="count")] == [movement_two]
    assert [item["id"] for item in filtered(movement_type="adjustment")] == [
        movement_five,
        movement_three,
    ]
    assert [item["id"] for item in filtered(movement_type="receipt")] == [
        movement_four,
        movement_one,
    ]
    assert [item["id"] for item in filtered(product_id=first_product["id"])] == [
        movement_three,
        movement_two,
        movement_one,
    ]
    assert [item["id"] for item in filtered(batch_id=batch_two)] == [
        movement_five,
        movement_four,
    ]
    assert [
        item["id"]
        for item in filtered(product_id=first_product["id"], movement_type="receipt")
    ] == [movement_one]
    assert [item["id"] for item in filtered(limit=2)] == [movement_five, movement_four]
    assert [item["id"] for item in filtered(limit=1)] == [movement_five]
    assert filtered(product_id=str(uuid4())) == []
    assert filtered(batch_id=str(uuid4())) == []

    assert client.get("/api/v1/inventory/movements", params={"limit": 0}).status_code == 422
    assert client.get("/api/v1/inventory/movements", params={"limit": 201}).status_code == 422
    assert client.get("/api/v1/inventory/movements", params={"limit": "abc"}).status_code == 422
    assert client.get("/api/v1/inventory/movements", params={"movement_type": "invalid"}).status_code == 422

    db.expire_all()
    assert len(db.scalars(select(StockMovement)).all()) == 5


def test_inventory_summary_uses_real_quantities_expiry_and_prices(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)
    p1 = create_product(
        client,
        name="داروی الف",
        barcode="10000001",
        generic_name=None,
        purchase_price_irr=100_000,
        reorder_point=10,
    )
    p2 = create_product(
        client,
        name="داروی ب",
        barcode="10000002",
        generic_name=None,
        purchase_price_irr=None,
        reorder_point=5,
    )
    p3 = create_product(
        client,
        name="داروی ج",
        barcode="10000003",
        generic_name=None,
        purchase_price_irr=50_000,
        reorder_point=3,
    )
    archived = create_product(
        client,
        name="داروی بایگانی",
        barcode="10000004",
        generic_name=None,
        purchase_price_irr=20_000,
        reorder_point=100,
    )
    create_product(
        client,
        name="داروی بدون سفارش",
        barcode="10000005",
        generic_name=None,
        purchase_price_irr=70_000,
        reorder_point=0,
    )

    p1_far = receive_ok(client, p1["id"], batch_number="P1-FAR", expiry_date=future(200), quantity=4)["batch"]
    receive_ok(client, p1["id"], batch_number="P1-NEAR", expiry_date=future(30), quantity=2)
    p1_expired = receive_ok(client, p1["id"], batch_number="P1-EXP", expiry_date=future(40), quantity=8)["batch"]
    set_batch_expiry(db, p1_expired["id"], future(-5))

    receive_ok(client, p2["id"], batch_number="P2-FAR", expiry_date=future(250), quantity=4)

    receive_ok(client, p3["id"], batch_number="P3-FAR", expiry_date=future(300), quantity=3)
    p3_expired = receive_ok(client, p3["id"], batch_number="P3-EXP", expiry_date=future(60), quantity=2)["batch"]
    set_batch_expiry(db, p3_expired["id"], future(-2))

    receive_ok(client, archived["id"], batch_number="ARCH-FAR", expiry_date=future(400), quantity=1)
    archive_response = client.patch(
        f"/api/v1/products/{archived['id']}",
        json={"is_archived": True},
    )
    assert archive_response.status_code == 200

    summary = client.get("/api/v1/inventory/summary")
    assert summary.status_code == 200
    assert summary.headers["cache-control"] == "no-store"
    data = summary.json()
    assert data == {
        "in_stock_batches": 7,
        "near_expiry_batches": 1,
        "expired_batches": 2,
        "inventory_value_irr": 1_670_000,
        "unpriced_batches": 1,
        "low_stock_products": 2,
        "near_expiry_days": NEAR_EXPIRY_DAYS,
    }

    # Counts change the active batch and the summary immediately.
    recount = client.post(
        f"/api/v1/inventory/batches/{p1_far['id']}/count",
        json={"counted_quantity": 10, "note": "شمارش مجدد"},
    )
    assert recount.status_code == 200
    updated = client.get("/api/v1/inventory/summary").json()
    assert updated["low_stock_products"] == 1
    assert updated["inventory_value_irr"] == 2_270_000
    assert updated["in_stock_batches"] == 7
    assert updated["near_expiry_batches"] == 1
    assert updated["expired_batches"] == 2

    db.expire_all()
    assert len(db.scalars(select(InventoryBatch)).all()) == 7
    assert len(db.scalars(select(StockMovement)).all()) == 8


def test_expiry_today_and_archived_stock_operations(client: TestClient, db: Session) -> None:
    register_owner_a(client)
    product = create_product(client, reorder_point=0)

    today_receipt = receive_stock(
        client,
        product["id"],
        batch_number="TODAY",
        expiry_date=today_in_tehran(),
        quantity=5,
    )
    assert today_receipt.status_code == 201, today_receipt.text
    batch = today_receipt.json()["batch"]
    assert batch["expiry_status"] == "expiring_soon"
    assert batch["days_until_expiry"] == 0

    add_today = receive_stock(
        client,
        product["id"],
        batch_number="TODAY",
        expiry_date=today_in_tehran(),
        quantity=2,
    )
    assert add_today.status_code == 201, add_today.text
    assert add_today.json()["batch"]["quantity_on_hand"] == 7

    different_date = receive_stock(
        client,
        product["id"],
        batch_number="TODAY",
        expiry_date=future(1),
        quantity=1,
    )
    assert different_date.status_code == 409

    set_batch_expiry(db, batch["id"], future(-1))
    disposal = client.post(
        f"/api/v1/inventory/batches/{batch['id']}/adjustments",
        json={"quantity_delta": -7, "note": "امحای بچ منقضی"},
    )
    assert disposal.status_code == 200, disposal.text
    assert disposal.json()["batch"]["quantity_on_hand"] == 0
    assert disposal.json()["batch"]["expiry_status"] == "expired"
    summary = client.get("/api/v1/inventory/summary").json()
    assert summary["in_stock_batches"] == 0
    assert summary["expired_batches"] == 0
    assert summary["near_expiry_batches"] == 0

    archived = create_product(
        client,
        name="محصول بایگانی‌شده",
        barcode="88889999",
        generic_name=None,
        reorder_point=10,
    )
    archived_batch = receive_ok(
        client,
        archived["id"],
        batch_number="ARCH-STOCK",
        expiry_date=future(180),
        quantity=4,
    )["batch"]
    assert client.get("/api/v1/inventory/summary").json()["low_stock_products"] == 1
    assert (
        client.patch(
            f"/api/v1/products/{archived['id']}",
            json={"is_archived": True},
        ).status_code
        == 200
    )

    assert client.get("/api/v1/inventory/summary").json()["low_stock_products"] == 0
    archived_receipt = receive_stock(
        client,
        archived["id"],
        batch_number="ARCH-NEW",
        expiry_date=future(180),
        quantity=1,
    )
    assert archived_receipt.status_code == 409
    assert "بایگانی" in archived_receipt.json()["detail"]

    count_existing = client.post(
        f"/api/v1/inventory/batches/{archived_batch['id']}/count",
        json={"counted_quantity": 3},
    )
    assert count_existing.status_code == 200, count_existing.text
    adjust_existing = client.post(
        f"/api/v1/inventory/batches/{archived_batch['id']}/adjustments",
        json={"quantity_delta": -1, "note": "اصلاح موجودی محصول بایگانی"},
    )
    assert adjust_existing.status_code == 200, adjust_existing.text
    assert adjust_existing.json()["batch"]["quantity_on_hand"] == 2
    assert adjust_existing.json()["batch"]["product_is_archived"] is True

    listed = client.get("/api/v1/inventory/batches").json()
    assert [item["id"] for item in listed] == [archived_batch["id"]]
    assert listed[0]["product_is_archived"] is True
    assert listed[0]["quantity_on_hand"] == 2
