"""Tests for M6 suppliers, loyalty, marketplace, analysis, and integrations."""

import hashlib
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.growth import (
    API_KEY_TOKEN_PREFIX,
    MAX_ACTIVE_API_KEYS_PER_PHARMACY,
    MAX_LOYALTY_POINTS,
)
from app.core.security import hash_password
from app.main import app
from app.models import (
    Customer,
    InquiryStatus,
    IntegrationApiKey,
    InventoryBatch,
    ListingStatus,
    LoyaltyTransaction,
    MarketplaceInquiry,
    MarketplaceListing,
    Product,
    StockMovement,
    Supplier,
    User,
    UserRole,
)
from app.services.inventory_service import today_in_tehran

OWNER_PASSWORD = "OwnerPass123"
STAFF_PASSWORD = "StaffPass123"
OWNER_A_MOBILE = "09130000101"
OWNER_B_MOBILE = "09130000102"
OWNER_C_MOBILE = "09130000103"
MANAGER_MOBILE = "09131112301"
EMPLOYEE_MOBILE = "09131112302"
DISTRIBUTOR_MOBILE = "09131112303"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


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


def add_distributor(db: Session, pharmacy_id: str, mobile_number: str) -> None:
    db.add(
        User(
            pharmacy_id=UUID(pharmacy_id),
            full_name="نماینده پخش",
            mobile_number=mobile_number,
            password_hash=hash_password(STAFF_PASSWORD),
            role=UserRole.DISTRIBUTOR,
            is_active=True,
        )
    )
    db.commit()


def product_payload(**overrides: object) -> dict[str, object]:
    return {
        "name": "استامینوفن ۵۰۰",
        "generic_name": "Paracetamol",
        "barcode": "6260000101",
        "category": "قرص",
        "company": "داروسازی ایران",
        "packaging": "جعبه",
        "unit": "عدد",
        "shelf_location": "قفسه A-2",
        "purchase_price_irr": 1000,
        "selling_price_irr": 2000,
        "reorder_point": 0,
        **overrides,
    }


def create_product(client: TestClient, **overrides: object) -> dict:
    response = client.post("/api/v1/products", json=product_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def future(days: int) -> date:
    return today_in_tehran() + timedelta(days=days)


def receive_ok(
    client: TestClient,
    product_id: str,
    *,
    batch_number: str = "LOT-1",
    expiry_date: date | None = None,
    quantity: int = 10,
) -> dict:
    response = client.post(
        "/api/v1/inventory/receipts",
        json={
            "product_id": product_id,
            "batch_number": batch_number,
            "expiry_date": (expiry_date or future(100)).isoformat(),
            "quantity": quantity,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def adjust_ok(
    client: TestClient,
    batch_id: str,
    *,
    quantity_delta: int = -1,
    note: str = "کسر شمارش",
) -> dict:
    response = client.post(
        f"/api/v1/inventory/batches/{batch_id}/adjustments",
        json={"quantity_delta": quantity_delta, "note": note},
    )
    assert response.status_code == 200, response.text
    return response.json()


def set_batch_expiry(db: Session, batch_id: str, expiry_date: date) -> None:
    batch = db.scalars(
        select(InventoryBatch).where(InventoryBatch.id == UUID(batch_id))
    ).one()
    batch.expiry_date = expiry_date
    db.commit()


def listing_payload(**overrides: object) -> dict[str, object]:
    return {
        "title": "استامینوفن ۵۰۰",
        "generic_name": "Paracetamol",
        "category": "قرص",
        "description": "موجودی مازاد سالم و دور از انقضا",
        "quantity": 20,
        "unit": "جعبه",
        "unit_price_irr": 125_000,
        "expiry_date": future(60).isoformat(),
        **overrides,
    }


def create_listing(client: TestClient, **overrides: object) -> dict:
    response = client.post("/api/v1/marketplace/listings", json=listing_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


# ---------------------------------------------------------------------------
# Suppliers
# ---------------------------------------------------------------------------


def test_suppliers_crud_search_roles_and_isolation(client: TestClient) -> None:
    owner_a = register_pharmacy(client)
    create_staff(client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager")
    create_staff(client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee")

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as owner_b_client,
        TestClient(app) as anonymous_client,
    ):
        register_pharmacy(
            owner_b_client,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200

        assert employee_client.get("/api/v1/suppliers").status_code == 200
        forbidden = employee_client.post(
            "/api/v1/suppliers", json={"name": "پخش البرز"}
        )
        assert forbidden.status_code == 403
        assert anonymous_client.get("/api/v1/suppliers").status_code == 401

        created = client.post(
            "/api/v1/suppliers",
            json={
                "name": "پخش البرز",
                "contact_name": "آقای رضایی",
                "phone": "۰۲۱-۸۸۸۸۸۸۸۸",
                "email": "sales@example.com",
                "address": "تهران، خیابان آزادی",
                "notes": "ارسال روزهای زوج",
            },
        )
        assert created.status_code == 201, created.text
        supplier = created.json()
        assert supplier["name"] == "پخش البرز"
        assert supplier["phone"] == "02188888888"
        assert supplier["contact_name"] == "آقای رضایی"
        assert supplier["is_archived"] is False
        assert "pharmacy_id" not in supplier
        assert created.headers["cache-control"] == "no-store"

        duplicate = client.post("/api/v1/suppliers", json={"name": "پخش البرز"})
        assert duplicate.status_code == 409

        manager_created = manager_client.post(
            "/api/v1/suppliers", json={"name": "پخش دارو", "phone": "02177777777"}
        )
        assert manager_created.status_code == 201, manager_created.text
        second = manager_created.json()
        assert employee_client.patch(
            f"/api/v1/suppliers/{second['id']}", json={"notes": "ویرایش کارمند"}
        ).status_code == 403
        edited = manager_client.patch(
            f"/api/v1/suppliers/{supplier['id']}",
            json={"contact_name": "خانم محمدی", "email": "office@example.com"},
        )
        assert edited.status_code == 200, edited.text
        assert edited.json()["contact_name"] == "خانم محمدی"
        assert edited.json()["name"] == "پخش البرز"

        # Persian-digit search finds the stored normalized phone.
        found = client.get("/api/v1/suppliers", params={"search": "۰۲۱۸۸۸۸"})
        assert found.status_code == 200
        assert [item["name"] for item in found.json()] == ["پخش البرز"]
        # Wildcard characters are matched literally.
        assert client.get("/api/v1/suppliers", params={"search": "%"}).json() == []

        for bad in (
            {"name": "x"},
            {"name": "پخش تست", "phone": "123"},
            {"name": "پخش تست", "email": "not-an-email"},
        ):
            assert client.post("/api/v1/suppliers", json=bad).status_code == 422

        archived = client.patch(
            f"/api/v1/suppliers/{second['id']}", json={"is_archived": True}
        )
        assert archived.status_code == 200
        assert archived.json()["is_archived"] is True
        assert [item["name"] for item in client.get("/api/v1/suppliers").json()] == [
            "پخش البرز"
        ]
        archived_list = client.get("/api/v1/suppliers", params={"status": "archived"})
        assert [item["name"] for item in archived_list.json()] == ["پخش دارو"]
        all_names = [
            item["name"]
            for item in client.get("/api/v1/suppliers", params={"status": "all"}).json()
        ]
        assert set(all_names) == {"پخش البرز", "پخش دارو"}

        duplicate_patch = client.patch(
            f"/api/v1/suppliers/{second['id']}",
            json={"name": "پخش البرز", "is_archived": False},
        )
        assert duplicate_patch.status_code == 409
        restored = client.patch(
            f"/api/v1/suppliers/{second['id']}", json={"is_archived": False}
        )
        assert restored.status_code == 200
        assert restored.json()["is_archived"] is False

        # Another pharmacy cannot see or edit pharmacy A's supplier, but may reuse the name.
        assert owner_b_client.get("/api/v1/suppliers").json() == []
        assert owner_b_client.patch(
            f"/api/v1/suppliers/{supplier['id']}", json={"notes": "نامعتبر"}
        ).status_code == 404
        other = owner_b_client.post("/api/v1/suppliers", json={"name": "پخش البرز"})
        assert other.status_code == 201, other.text

    assert owner_a["pharmacy"]["name"] == "داروخانه سلامت"


# ---------------------------------------------------------------------------
# Customers and loyalty
# ---------------------------------------------------------------------------


def test_customer_loyalty_ledger_roles_and_isolation(client: TestClient, db: Session) -> None:
    owner_a = register_pharmacy(client)
    create_staff(client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager")
    create_staff(client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee")
    add_distributor(db, owner_a["pharmacy"]["id"], DISTRIBUTOR_MOBILE)

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as distributor_client,
        TestClient(app) as owner_b_client,
        TestClient(app) as anonymous_client,
    ):
        register_pharmacy(
            owner_b_client,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(distributor_client, DISTRIBUTOR_MOBILE, STAFF_PASSWORD).status_code == 200

        created = employee_client.post(
            "/api/v1/customers",
            json={
                "full_name": "مینا تهرانی",
                "mobile_number": "۰۹۱۲ ۳۴۵ ۶۷۸۹",
                "notes": "علاقه‌مند به اطلاع‌رسانی تخفیف‌ها",
            },
        )
        assert created.status_code == 201, created.text
        customer = created.json()
        assert customer["mobile_number"] == "09123456789"
        assert customer["loyalty_points"] == 0
        assert customer["is_archived"] is False
        assert "pharmacy_id" not in customer
        customer_id = customer["id"]

        duplicate = manager_client.post(
            "/api/v1/customers",
            json={"full_name": "مینا دیگر", "mobile_number": "+989123456789"},
        )
        assert duplicate.status_code == 409

        # Same mobile may enroll at another pharmacy.
        assert owner_b_client.post(
            "/api/v1/customers",
            json={"full_name": "مینا تهرانی", "mobile_number": "09123456789"},
        ).status_code == 201

        earn = employee_client.post(
            f"/api/v1/customers/{customer_id}/transactions",
            json={"transaction_type": "earn", "points_delta": 100, "note": "خرید حضوری"},
        )
        assert earn.status_code == 201, earn.text
        earn_body = earn.json()
        assert earn_body["customer"]["loyalty_points"] == 100
        assert earn_body["transaction"]["points_after"] == 100
        assert earn_body["transaction"]["performed_by_name"] == "مریم احمدی"
        assert earn_body["transaction"]["performed_by_role"] == "employee"
        assert "performed_by_user_id" not in earn_body["transaction"]

        redeem = manager_client.post(
            f"/api/v1/customers/{customer_id}/transactions",
            json={"transaction_type": "redeem", "points_delta": -40, "note": "تحویل جایزه"},
        )
        assert redeem.status_code == 201, redeem.text
        assert redeem.json()["customer"]["loyalty_points"] == 60
        assert redeem.json()["transaction"]["points_after"] == 60

        adjustment = client.post(
            f"/api/v1/customers/{customer_id}/transactions",
            json={"transaction_type": "adjustment", "points_delta": 5, "note": "اصلاح امتیاز"},
        )
        assert adjustment.status_code == 201, adjustment.text
        assert adjustment.json()["customer"]["loyalty_points"] == 65

        ledger = client.get(f"/api/v1/customers/{customer_id}/transactions").json()
        assert [entry["points_delta"] for entry in ledger] == [5, -40, 100]
        assert [entry["points_after"] for entry in ledger] == [65, 60, 100]
        assert all("note" in entry and "created_at" in entry for entry in ledger)
        db.expire_all()
        stored = db.scalars(select(Customer).where(Customer.id == UUID(customer_id))).one()
        ledger_sum = db.scalar(
            select(func.coalesce(func.sum(LoyaltyTransaction.points_delta), 0)).where(
                LoyaltyTransaction.customer_id == stored.id
            )
        )
        assert stored.loyalty_points == 65
        assert ledger_sum == 65

        insufficient = client.post(
            f"/api/v1/customers/{customer_id}/transactions",
            json={"transaction_type": "redeem", "points_delta": -500, "note": "بیش از موجودی"},
        )
        assert insufficient.status_code == 409
        over_limit = client.post(
            f"/api/v1/customers/{customer_id}/transactions",
            json={
                "transaction_type": "earn",
                "points_delta": MAX_LOYALTY_POINTS,
                "note": "فراتر از سقف",
            },
        )
        assert over_limit.status_code == 409
        assert client.get(f"/api/v1/customers/{customer_id}/transactions").json()[0][
            "points_after"
        ] == 65

        for bad in (
            {"transaction_type": "earn", "points_delta": -5, "note": "نامعتبر"},
            {"transaction_type": "redeem", "points_delta": 5, "note": "نامعتبر"},
            {"transaction_type": "adjustment", "points_delta": 0, "note": "نامعتبر"},
            {"transaction_type": "earn", "points_delta": 5, "note": "x"},
        ):
            assert client.post(
                f"/api/v1/customers/{customer_id}/transactions", json=bad
            ).status_code == 422

        # Only a trailing search matches the customer; literal wildcard is not a match.
        found = client.get("/api/v1/customers", params={"search": "۰۹۱۲۳۴۵"}).json()
        assert [item["id"] for item in found] == [customer_id]
        assert client.get("/api/v1/customers", params={"search": "%"}).json() == []

        edited = employee_client.patch(
            f"/api/v1/customers/{customer_id}", json={"full_name": "مینا تهرانی‌نژاد"}
        )
        assert edited.status_code == 200
        assert edited.json()["full_name"] == "مینا تهرانی‌نژاد"
        assert employee_client.patch(
            f"/api/v1/customers/{customer_id}", json={"mobile_number": "09120000000"}
        ).json()["mobile_number"] == "09120000000"

        archived = client.patch(
            f"/api/v1/customers/{customer_id}", json={"is_archived": True}
        )
        assert archived.status_code == 200
        assert archived.json()["is_archived"] is True
        assert client.get("/api/v1/customers").json() == []
        archived_rows = client.get("/api/v1/customers", params={"status": "archived"}).json()
        assert [item["id"] for item in archived_rows] == [customer_id]
        blocked = client.post(
            f"/api/v1/customers/{customer_id}/transactions",
            json={"transaction_type": "earn", "points_delta": 1, "note": "پس از بایگانی"},
        )
        assert blocked.status_code == 409
        # History remains readable and the ledger has no edit/delete routes.
        assert len(client.get(f"/api/v1/customers/{customer_id}/transactions").json()) == 3
        tx_id = earn_body["transaction"]["id"]
        assert client.patch(
            f"/api/v1/customers/{customer_id}/transactions/{tx_id}",
            json={"note": "ویرایش"},
        ).status_code in (404, 405)
        assert client.delete(
            f"/api/v1/customers/{customer_id}/transactions/{tx_id}"
        ).status_code in (404, 405)
        assert client.patch(
            f"/api/v1/customers/{customer_id}", json={"is_archived": False}
        ).status_code == 200

        # Cross-pharmacy isolation and role checks.
        owner_b_customers = owner_b_client.get("/api/v1/customers").json()
        assert len(owner_b_customers) == 1
        other_id = owner_b_customers[0]["id"]
        assert client.get(f"/api/v1/customers/{other_id}/transactions").status_code == 404
        assert client.patch(
            f"/api/v1/customers/{other_id}", json={"notes": "نامعتبر"}
        ).status_code == 404
        assert client.post(
            f"/api/v1/customers/{other_id}/transactions",
            json={"transaction_type": "earn", "points_delta": 1, "note": "نامعتبر"},
        ).status_code == 404
        assert owner_b_client.get(
            f"/api/v1/customers/{customer_id}/transactions"
        ).status_code == 404
        assert owner_b_client.get("/api/v1/customers").json()[0]["loyalty_points"] == 0

        assert distributor_client.get("/api/v1/customers").status_code == 403
        assert distributor_client.post(
            "/api/v1/customers",
            json={"full_name": "نماینده", "mobile_number": "09125555555"},
        ).status_code == 403
        assert anonymous_client.get("/api/v1/customers").status_code == 401
        csrf = client.post(
            "/api/v1/customers",
            headers={"Origin": "https://evil.example"},
            json={"full_name": "میان‌سایتی", "mobile_number": "09126666666"},
        )
        assert csrf.status_code == 403
        persisted = db.scalars(
            select(Supplier).where(Supplier.pharmacy_id == UUID(owner_a["pharmacy"]["id"]))
        ).all()
        assert persisted == []


# ---------------------------------------------------------------------------
# Marketplace
# ---------------------------------------------------------------------------


def test_marketplace_listing_lifecycle_roles_and_visibility(client: TestClient) -> None:
    register_pharmacy(client, pharmacy_name="داروخانه سلامت")
    create_staff(client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager")
    create_staff(client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee")

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as owner_b_client,
        TestClient(app) as anonymous_client,
    ):
        register_pharmacy(
            owner_b_client,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200

        assert employee_client.post(
            "/api/v1/marketplace/listings", json=listing_payload()
        ).status_code == 403
        assert anonymous_client.get("/api/v1/marketplace/listings").status_code == 401

        created = client.post("/api/v1/marketplace/listings", json=listing_payload())
        assert created.status_code == 201, created.text
        listing = created.json()
        listing_id = listing["id"]
        assert listing["status"] == "active"
        assert listing["seller_pharmacy_name"] == "داروخانه سلامت"
        assert listing["is_own"] is True
        assert listing["price_source"] == "seller_reported"
        assert listing["price_recorded_at"]
        for hidden in ("seller_pharmacy_id", "created_by_user_id", "pharmacy_id"):
            assert hidden not in listing
        assert created.headers["cache-control"] == "no-store"

        manager_listing = manager_client.post(
            "/api/v1/marketplace/listings",
            json=listing_payload(title="قطره سرم", unit="بطری", quantity=10),
        )
        assert manager_listing.status_code == 201, manager_listing.text

        # Other pharmacies can browse active listings, with no private IDs exposed.
        browsed = owner_b_client.get("/api/v1/marketplace/listings")
        assert browsed.status_code == 200
        assert {item["id"] for item in browsed.json()} == {listing_id, manager_listing.json()["id"]}
        assert all(item["is_own"] is False for item in browsed.json())
        search = owner_b_client.get(
            "/api/v1/marketplace/listings", params={"search": "استامینوفن"}
        ).json()
        assert [item["id"] for item in search] == [listing_id]
        assert owner_b_client.get(
            "/api/v1/marketplace/listings", params={"search": "%"}
        ).json() == []
        assert employee_client.get("/api/v1/marketplace/listings").json()[0]["is_own"] is True
        assert owner_b_client.get("/api/v1/marketplace/listings/mine").json() == []

        # Ownership and roles guard editing.
        assert employee_client.patch(
            f"/api/v1/marketplace/listings/{listing_id}", json={"quantity": 5}
        ).status_code == 403
        assert owner_b_client.patch(
            f"/api/v1/marketplace/listings/{listing_id}", json={"quantity": 5}
        ).status_code == 404
        assert employee_client.get("/api/v1/marketplace/listings/mine").status_code == 403

        # Price updates refresh price_recorded_at; status-only edits do not.
        old_price_time = listing["price_recorded_at"]
        priced = client.patch(
            f"/api/v1/marketplace/listings/{listing_id}",
            json={"unit_price_irr": 150_000, "description": "قیمت به‌روزشده"},
        )
        assert priced.status_code == 200, priced.text
        assert priced.json()["unit_price_irr"] == 150_000
        assert priced.json()["price_recorded_at"] >= old_price_time
        priced_time = priced.json()["price_recorded_at"]

        closed = client.patch(
            f"/api/v1/marketplace/listings/{listing_id}", json={"status": "closed"}
        )
        assert closed.status_code == 200
        assert closed.json()["status"] == "closed"
        assert closed.json()["price_recorded_at"] == priced_time
        ids_after_close = {
            item["id"] for item in owner_b_client.get("/api/v1/marketplace/listings").json()
        }
        assert listing_id not in ids_after_close
        mine = client.get("/api/v1/marketplace/listings/mine").json()
        assert {item["id"] for item in mine} == {listing_id, manager_listing.json()["id"]}
        active_mine = client.get(
            "/api/v1/marketplace/listings/mine", params={"status": "active"}
        ).json()
        assert [item["id"] for item in active_mine] == [manager_listing.json()["id"]]
        closed_mine = client.get(
            "/api/v1/marketplace/listings/mine", params={"status": "closed"}
        ).json()
        assert [item["id"] for item in closed_mine] == [listing_id]

        reopened = client.patch(
            f"/api/v1/marketplace/listings/{listing_id}", json={"status": "active"}
        )
        assert reopened.status_code == 200
        assert reopened.json()["status"] == "active"
        assert listing_id in {
            item["id"] for item in owner_b_client.get("/api/v1/marketplace/listings").json()
        }

        # Validation boundaries.
        assert client.post(
            "/api/v1/marketplace/listings",
            json=listing_payload(expiry_date=future(-1).isoformat()),
        ).status_code == 422
        assert client.post(
            "/api/v1/marketplace/listings", json=listing_payload(quantity=0)
        ).status_code == 422
        assert client.post(
            "/api/v1/marketplace/listings", json=listing_payload(unit_price_irr=-1)
        ).status_code == 422
        assert client.patch(
            f"/api/v1/marketplace/listings/{listing_id}", json={}
        ).status_code == 422
        assert client.patch(
            f"/api/v1/marketplace/listings/{listing_id}",
            json={"expiry_date": future(-2).isoformat()},
        ).status_code == 422


def test_marketplace_inquiries_flow_roles_and_isolation(client: TestClient, db: Session) -> None:
    owner_a = register_pharmacy(client, pharmacy_name="داروخانه سلامت")
    create_staff(client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager")
    create_staff(client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee")
    add_distributor(db, owner_a["pharmacy"]["id"], DISTRIBUTOR_MOBILE)

    with (
        TestClient(app) as manager_a_client,
        TestClient(app) as employee_a_client,
        TestClient(app) as distributor_a_client,
        TestClient(app) as owner_b_client,
        TestClient(app) as manager_b_client,
        TestClient(app) as employee_b_client,
        TestClient(app) as owner_c_client,
        TestClient(app) as anonymous_client,
    ):
        register_pharmacy(
            owner_b_client,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        # Create B's manager through B's owner session.
        assert owner_b_client.post(
            "/api/v1/staff",
            json={
                "full_name": "نرگس کریمی",
                "mobile_number": "09131112304",
                "password": STAFF_PASSWORD,
                "role": "manager",
            },
        ).status_code == 201
        assert owner_b_client.post(
            "/api/v1/staff",
            json={
                "full_name": "حسین رضایی",
                "mobile_number": "09131112305",
                "password": STAFF_PASSWORD,
                "role": "employee",
            },
        ).status_code == 201
        register_pharmacy(
            owner_c_client,
            pharmacy_name="داروخانه نور",
            owner_full_name="زهرا کاظمی",
            mobile_number=OWNER_C_MOBILE,
        )
        assert log_in(manager_a_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_a_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(distributor_a_client, DISTRIBUTOR_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(manager_b_client, "09131112304", STAFF_PASSWORD).status_code == 200
        assert log_in(employee_b_client, "09131112305", STAFF_PASSWORD).status_code == 200

        listing_a = create_listing(client)
        second_listing = create_listing(client, title="قطره سرم", quantity=8)
        closed_listing = create_listing(client, title="پماد سوختگی")
        assert client.patch(
            f"/api/v1/marketplace/listings/{closed_listing['id']}",
            json={"status": "closed"},
        ).status_code == 200

        assert employee_b_client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 5, "message": "برای خرید عمده نیاز داریم."},
        ).status_code == 403
        assert anonymous_client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 5, "message": "برای خرید عمده نیاز داریم."},
        ).status_code == 401
        assert employee_b_client.get("/api/v1/marketplace/inquiries").status_code == 403

        # Buyer B's manager sends an inquiry to A's listing.
        sent = manager_b_client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 5, "message": "برای خرید عمده نیاز داریم."},
        )
        assert sent.status_code == 201, sent.text
        inquiry = sent.json()
        inquiry_id = inquiry["id"]
        assert inquiry["status"] == "pending"
        assert inquiry["direction"] == "sent"
        assert inquiry["listing_title"] == "استامینوفن ۵۰۰"
        assert inquiry["listing_unit"] == "جعبه"
        assert inquiry["seller_pharmacy_name"] == "داروخانه سلامت"
        assert inquiry["buyer_pharmacy_name"] == "داروخانه مهر"
        assert inquiry["created_by_name"] == "نرگس کریمی"
        for hidden in ("buyer_pharmacy_id", "created_by_user_id", "pharmacy_id"):
            assert hidden not in inquiry
        assert sent.headers["cache-control"] == "no-store"

        assert manager_b_client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 2, "message": "درخواست تکراری"},
        ).status_code == 409
        assert manager_b_client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 99, "message": "بیشتر از مقدار آگهی"},
        ).status_code == 422
        assert manager_b_client.post(
            f"/api/v1/marketplace/listings/{closed_listing['id']}/inquiries",
            json={"quantity": 1, "message": "آگهی بسته است"},
        ).status_code == 409
        assert manager_b_client.post(
            f"/api/v1/marketplace/listings/{uuid4()}/inquiries",
            json={"quantity": 1, "message": "آگهی ناموجود"},
        ).status_code == 404
        assert client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 1, "message": "درخواست برای آگهی خودم"},
        ).status_code == 409
        assert manager_b_client.post(
            f"/api/v1/marketplace/listings/{listing_a['id']}/inquiries",
            json={"quantity": 1, "message": "کم"},
        ).status_code == 422

        # Visibility: seller sees received, buyer sees sent, C sees nothing.
        received = client.get("/api/v1/marketplace/inquiries").json()
        assert [item["id"] for item in received] == [inquiry_id]
        assert received[0]["direction"] == "received"
        assert received[0]["buyer_pharmacy_name"] == "داروخانه مهر"
        assert manager_b_client.get(
            "/api/v1/marketplace/inquiries", params={"scope": "sent"}
        ).json()[0]["direction"] == "sent"
        assert client.get("/api/v1/marketplace/inquiries", params={"scope": "sent"}).json() == []
        assert manager_b_client.get("/api/v1/marketplace/inquiries").json() == []
        assert owner_c_client.get("/api/v1/marketplace/inquiries").json() == []
        assert owner_c_client.get(
            "/api/v1/marketplace/inquiries", params={"scope": "sent"}
        ).json() == []

        # Status transitions and cross-pharmacy protections.
        assert owner_c_client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "accepted"}
        ).status_code == 404
        assert employee_a_client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "accepted"}
        ).status_code == 403
        assert employee_b_client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "withdrawn"}
        ).status_code == 403
        assert distributor_a_client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "accepted"}
        ).status_code == 403
        assert client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "withdrawn"}
        ).status_code == 409
        assert manager_b_client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "accepted"}
        ).status_code == 409
        accepted = client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "accepted"}
        )
        assert accepted.status_code == 200, accepted.text
        assert accepted.json()["status"] == "accepted"
        assert accepted.json()["direction"] == "received"
        assert client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "declined"}
        ).status_code == 409
        assert manager_b_client.patch(
            f"/api/v1/marketplace/inquiries/{inquiry_id}", json={"status": "withdrawn"}
        ).status_code == 409

        second = manager_b_client.post(
            f"/api/v1/marketplace/listings/{second_listing['id']}/inquiries",
            json={"quantity": 2, "message": "درخواست دوم برای بررسی"},
        )
        assert second.status_code == 201, second.text
        second_id = second.json()["id"]
        assert client.patch(
            f"/api/v1/marketplace/inquiries/{second_id}", json={"status": "declined"}
        ).status_code == 200
        withdrawn = owner_b_client.patch(
            f"/api/v1/marketplace/inquiries/{second_id}", json={"status": "withdrawn"}
        )
        assert withdrawn.status_code == 409  # already resolved
        another = manager_b_client.post(
            f"/api/v1/marketplace/listings/{second_listing['id']}/inquiries",
            json={"quantity": 3, "message": "درخواست جدید پس از رد شدن"},
        )
        assert another.status_code == 201, another.text
        withdrawn_ok = owner_b_client.patch(
            f"/api/v1/marketplace/inquiries/{another.json()['id']}",
            json={"status": "withdrawn"},
        )
        assert withdrawn_ok.status_code == 200
        assert withdrawn_ok.json()["status"] == "withdrawn"
        assert withdrawn_ok.json()["direction"] == "sent"
        assert client.patch(
            f"/api/v1/marketplace/inquiries/{another.json()['id']}",
            json={"status": "accepted"},
        ).status_code == 409

        # Stored statuses match and no inquiry is hard-deleted.
        db.expire_all()
        assert db.scalars(select(MarketplaceInquiry)).all()
        assert db.scalars(select(MarketplaceListing)).all()
        assert db.scalar(
            select(func.count()).select_from(MarketplaceInquiry)
        ) == 3
        db_statuses = {
            row.id: row.status
            for row in db.scalars(select(MarketplaceInquiry)).all()
        }
        assert db_statuses[UUID(inquiry_id)] == InquiryStatus.ACCEPTED
        assert db.scalars(select(MarketplaceListing)).first().status in (
            ListingStatus.ACTIVE,
            ListingStatus.CLOSED,
        )


# ---------------------------------------------------------------------------
# Deterministic inventory analysis
# ---------------------------------------------------------------------------


def test_inventory_analysis_math_consistency_and_roles(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client, pharmacy_name="داروخانه سلامت")
    create_staff(client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager")
    create_staff(client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee")

    # P1: shortage 6, recent reduction 2 -> recommended 6.
    p1 = create_product(
        client, name="استامینوفن", barcode="6260000201", purchase_price_irr=1000,
        selling_price_irr=2000, reorder_point=10,
    )
    p1_batch = receive_ok(client, p1["id"], batch_number="P1-1", quantity=6)["batch"]
    adjust_ok(client, p1_batch["id"], quantity_delta=-2, note="کسر شمارش")

    # P2: unpriced, shortage 1, recent reduction 10 -> recommended 10.
    p2 = create_product(
        client, name="قطره سرم", barcode="6260000202", purchase_price_irr=None,
        selling_price_irr=None, reorder_point=5,
    )
    p2_batch = receive_ok(client, p2["id"], batch_number="P2-1", quantity=14)["batch"]
    adjust_ok(client, p2_batch["id"], quantity_delta=-10, note="کسر شمارش")

    # P3: dead stock (no reductions), priced.
    p3 = create_product(
        client, name="پماد سوختگی", barcode="6260000203", purchase_price_irr=500,
        selling_price_irr=700, reorder_point=0,
    )
    receive_ok(client, p3["id"], batch_number="P3-1", quantity=5)

    # P4: expired 3 + near-expiry 2; sellable 2 is dead stock.
    p4 = create_product(
        client, name="شربت سرفه", barcode="6260000204", purchase_price_irr=2000,
        selling_price_irr=2500, reorder_point=0,
    )
    p4_expired = receive_ok(
        client, p4["id"], batch_number="P4-EXP", expiry_date=future(30), quantity=3
    )["batch"]
    set_batch_expiry(db, p4_expired["id"], future(-1))
    receive_ok(
        client, p4["id"], batch_number="P4-NEAR", expiry_date=future(10), quantity=2
    )

    # P5: archived stock still counts in inventory value and expiry, not in active stats.
    p5 = create_product(
        client, name="محصول بایگانی‌شده", barcode="6260000205", purchase_price_irr=700,
        selling_price_irr=900, reorder_point=50,
    )
    receive_ok(client, p5["id"], batch_number="P5-1", quantity=1)
    assert client.patch(
        f"/api/v1/products/{p5['id']}", json={"is_archived": True}
    ).status_code == 200

    # P6: active with no stock, missing barcode and selling price.
    create_product(
        client, name="محصول بدون موجودی", barcode=None, purchase_price_irr=300,
        selling_price_irr=None, reorder_point=0,
    )

    response = client.get("/api/v1/intelligence/inventory-analysis")
    assert response.status_code == 200, response.text
    analysis = response.json()
    assert response.headers["cache-control"] == "no-store"
    assert analysis["analysis_mode"] == "deterministic"
    assert analysis["window_days"] == 30
    assert analysis["near_expiry_days"] == 90
    assert analysis["generated_for_date"] == today_in_tehran().isoformat()
    assert analysis["disclaimer"]
    assert "pharmacy_id" not in response.text

    summary = analysis["summary"]
    assert summary == {
        "active_products": 5,
        "archived_products": 1,
        "in_stock_batches": 6,
        "low_stock_products": 2,
        "expired_batches": 1,
        "near_expiry_batches": 1,
        "inventory_value_irr": 17_200,
        "expired_value_irr": 6_000,
        "near_expiry_value_irr": 4_000,
        "unpriced_products": 1,
        "dead_stock_products": 2,
        "dead_stock_value_irr": 6_500,
    }

    recs = analysis["reorder_recommendations"]
    assert [row["product_id"] for row in recs] == [p1["id"], p2["id"]]
    assert recs[0]["shortage"] == 6
    assert recs[0]["recent_reduction_quantity"] == 2
    assert recs[0]["recommended_order_quantity"] == 6
    assert recs[0]["sellable_quantity"] == 4
    assert recs[0]["reorder_point"] == 10
    assert recs[1]["shortage"] == 1
    assert recs[1]["recent_reduction_quantity"] == 10
    assert recs[1]["recommended_order_quantity"] == 10
    assert recs[1]["product_generic_name"] == "Paracetamol"

    risks = analysis["expiry_risks"]
    assert [(row["batch_number"], row["expiry_state"]) for row in risks] == [
        ("P4-EXP", "expired"),
        ("P4-NEAR", "near_expiry"),
    ]
    assert risks[0]["quantity_on_hand"] == 3
    assert risks[0]["stock_value_irr"] == 6_000
    assert risks[0]["days_until_expiry"] == -1
    assert risks[1]["quantity_on_hand"] == 2
    assert risks[1]["stock_value_irr"] == 4_000
    assert risks[1]["days_until_expiry"] == 10
    assert all("product_is_archived" not in row for row in risks)

    dead = analysis["dead_stock"]
    assert [row["product_id"] for row in dead] == [p4["id"], p3["id"]]
    assert dead[0]["sellable_quantity"] == 2
    assert dead[0]["stock_value_irr"] == 4_000
    assert dead[1]["stock_value_irr"] == 2_500

    assert analysis["data_quality"] == {
        "active_products_missing_purchase_price": 1,
        "active_products_missing_selling_price": 2,
        "active_products_missing_barcode": 1,
    }

    insights = analysis["insights"]
    assert len(insights) == 5
    assert "۲ محصول فعال زیر نقطه سفارش" in insights[0]
    assert "۷ واحد" in insights[0] and "۱۶ واحد" in insights[0]
    assert "۱ بچ منقضی" in insights[1] and "۱٬۰۰۰ تومان" in insights[1]
    assert "۲ محصول فعال دارای موجودی قابل فروش در ۳۰ روز گذشته" in insights[2]
    assert "۶۵۰ تومان" in insights[2]
    assert "قیمت خرید ثبت نشده" in insights[3]
    assert "فاقد بارکد" in insights[4] and "۲" in insights[4]

    # Consistency with the existing alert and valuation reports.
    alerts = client.get("/api/v1/inventory/alerts").json()
    assert len(alerts["low_stock"]) == summary["low_stock_products"]
    assert len(alerts["expired"]) == summary["expired_batches"]
    assert len(alerts["near_expiry"]) == summary["near_expiry_batches"]
    valuation = client.get("/api/v1/reports/valuation").json()
    assert valuation["totals"]["inventory_value_irr"] == summary["inventory_value_irr"]
    assert valuation["totals"]["unpriced_products"] == summary["unpriced_products"]
    assert valuation["totals"]["expired_quantity"] == 3
    assert valuation["totals"]["near_expiry_quantity"] == 2
    assert valuation["totals"]["total_quantity"] == 19

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as anonymous_client,
    ):
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert manager_client.get("/api/v1/intelligence/inventory-analysis").status_code == 200
        assert employee_client.get("/api/v1/intelligence/inventory-analysis").status_code == 403
        assert anonymous_client.get("/api/v1/intelligence/inventory-analysis").status_code == 401

    # Analysis and reports survive rollback/cleanup without touching the ledger.
    assert db.scalars(select(StockMovement)).all()


def test_inventory_analysis_window_validation_and_isolation(
    client: TestClient, db: Session
) -> None:
    register_pharmacy(client, pharmacy_name="داروخانه سلامت")
    product = create_product(
        client, name="داروی الف", barcode="6260000301", purchase_price_irr=2000,
        reorder_point=10,
    )
    batch = receive_ok(client, product["id"], batch_number="W-1", quantity=8)["batch"]
    movement = adjust_ok(client, batch["id"], quantity_delta=-1, note="کسر شمارش")["movement"]

    default = client.get("/api/v1/intelligence/inventory-analysis").json()
    assert default["window_days"] == 30
    assert default["reorder_recommendations"][0]["recent_reduction_quantity"] == 1
    assert default["reorder_recommendations"][0]["recommended_order_quantity"] == 3

    # Move the reduction 40 days into the past: outside 30 days, inside 180 days.
    row = db.scalars(
        select(StockMovement).where(StockMovement.id == UUID(movement["id"]))
    ).one()
    row.created_at = datetime.now(UTC) - timedelta(days=40)
    db.commit()

    outside = client.get("/api/v1/intelligence/inventory-analysis").json()
    assert outside["reorder_recommendations"][0]["recent_reduction_quantity"] == 0
    assert outside["reorder_recommendations"][0]["recommended_order_quantity"] == 3
    inside = client.get(
        "/api/v1/intelligence/inventory-analysis", params={"window_days": 180}
    ).json()
    assert inside["window_days"] == 180
    assert inside["reorder_recommendations"][0]["recent_reduction_quantity"] == 1

    assert client.get(
        "/api/v1/intelligence/inventory-analysis", params={"window_days": 6}
    ).status_code == 422
    assert client.get(
        "/api/v1/intelligence/inventory-analysis", params={"window_days": 181}
    ).status_code == 422
    assert client.get(
        "/api/v1/intelligence/inventory-analysis", params={"window_days": "abc"}
    ).status_code == 422

    with TestClient(app) as other_client:
        register_pharmacy(
            other_client,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        other = other_client.get("/api/v1/intelligence/inventory-analysis")
        assert other.status_code == 200
        body = other.json()
        assert body["summary"]["active_products"] == 0
        assert body["summary"]["inventory_value_irr"] == 0
        assert body["reorder_recommendations"] == []
        assert body["expiry_risks"] == []
        assert body["dead_stock"] == []
        assert "داروی الف" not in other.text


# ---------------------------------------------------------------------------
# Integration API keys and external feeds
# ---------------------------------------------------------------------------


def test_integration_api_key_management_feeds_and_isolation(
    client: TestClient, db: Session
) -> None:
    owner_a = register_pharmacy(client, pharmacy_name="داروخانه سلامت")
    create_staff(client, full_name="رضا کریمی", mobile_number=MANAGER_MOBILE, role="manager")
    create_staff(client, full_name="مریم احمدی", mobile_number=EMPLOYEE_MOBILE, role="employee")
    add_distributor(db, owner_a["pharmacy"]["id"], DISTRIBUTOR_MOBILE)

    product_a = create_product(
        client, name="محصول داروخانه الف", barcode="6260000401",
        purchase_price_irr=5000, selling_price_irr=8000, reorder_point=5,
    )
    receive_ok(client, product_a["id"], batch_number="A-1", quantity=1)

    with (
        TestClient(app) as manager_client,
        TestClient(app) as employee_client,
        TestClient(app) as distributor_client,
        TestClient(app) as owner_b_client,
        TestClient(app) as anonymous_client,
    ):
        register_pharmacy(
            owner_b_client,
            pharmacy_name="داروخانه مهر",
            owner_full_name="علی رضایی",
            mobile_number=OWNER_B_MOBILE,
        )
        product_b = create_product(
            owner_b_client, name="محصول داروخانه ب", barcode="6260000402",
            purchase_price_irr=9000, selling_price_irr=12000, reorder_point=5,
        )
        receive_ok(owner_b_client, product_b["id"], batch_number="B-1", quantity=2)
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(distributor_client, DISTRIBUTOR_MOBILE, STAFF_PASSWORD).status_code == 200

        assert client.get("/api/v1/integrations/api-keys").json() == []
        assert anonymous_client.get("/api/v1/integrations/api-keys").status_code == 401
        for non_owner in (manager_client, employee_client, distributor_client):
            assert non_owner.get("/api/v1/integrations/api-keys").status_code == 403
            assert non_owner.post(
                "/api/v1/integrations/api-keys", json={"name": "کلید نامجاز"}
            ).status_code == 403
        assert client.post(
            "/api/v1/integrations/api-keys",
            headers={"Origin": "https://evil.example"},
            json={"name": "کلید میان‌سایتی"},
        ).status_code == 403
        assert client.post(
            "/api/v1/integrations/api-keys", json={"name": "x"}
        ).status_code == 422

        created = client.post(
            "/api/v1/integrations/api-keys",
            json={"name": "اتصال نرم‌افزار حسابداری"},
        )
        assert created.status_code == 201, created.text
        key_body = created.json()
        token = key_body["api_key"]
        key_id = key_body["id"]
        assert token.startswith(API_KEY_TOKEN_PREFIX)
        assert key_body["key_prefix"] == token[:12]
        assert key_body["scopes"] == ["alerts:read", "analysis:read"]
        assert key_body["is_active"] is True
        assert key_body["created_by_name"] == "سارا محمدی"
        assert key_body["revoked_at"] is None
        assert "key_hash" not in key_body
        assert "pharmacy_id" not in key_body
        assert created.headers["cache-control"] == "no-store"

        listed = client.get("/api/v1/integrations/api-keys").json()
        assert [item["id"] for item in listed] == [key_id]
        assert "api_key" not in listed[0]
        assert "key_hash" not in listed[0]
        assert manager_client.get("/api/v1/integrations/api-keys").status_code == 403

        db.expire_all()
        stored = db.scalars(
            select(IntegrationApiKey).where(IntegrationApiKey.id == UUID(key_id))
        ).one()
        assert stored.key_hash == hashlib.sha256(token.encode("utf-8")).hexdigest()
        assert stored.key_hash != token
        assert len(stored.key_hash) == 64
        assert token not in {
            str(value)
            for value in (
                stored.id,
                stored.key_prefix,
                stored.key_hash,
                stored.name,
            )
        }

        # External feed authentication failures.
        feed_paths = [
            "/api/v1/integrations/feed/alerts",
            "/api/v1/integrations/feed/inventory-analysis",
        ]
        for path in feed_paths:
            assert client.get(path).status_code == 401
            assert client.get(path, headers={"Authorization": "Bearer pmk_invalid"}).status_code == 401
            assert client.get(path, headers={"Authorization": f"Basic {token}"}).status_code == 401
            assert anonymous_client.get(path).status_code == 401
        missing = client.get("/api/v1/integrations/feed/alerts")
        assert missing.headers.get("www-authenticate") == "Bearer"

        headers = {"Authorization": f"Bearer {token}"}
        alerts = client.get(feed_paths[0], headers=headers)
        assert alerts.status_code == 200, alerts.text
        assert alerts.headers["cache-control"] == "no-store"
        alerts_body = alerts.json()
        assert [row["product_name"] for row in alerts_body["low_stock"]] == [
            "محصول داروخانه الف"
        ]
        assert "محصول داروخانه ب" not in alerts.text
        assert "pharmacy_id" not in alerts.text

        analysis = client.get(
            feed_paths[1], params={"window_days": 7}, headers=headers
        )
        assert analysis.status_code == 200, analysis.text
        body = analysis.json()
        assert body["window_days"] == 7
        assert body["summary"]["active_products"] == 1
        assert body["summary"]["low_stock_products"] == 1
        assert body["reorder_recommendations"][0]["product_name"] == "محصول داروخانه الف"
        assert "محصول داروخانه ب" not in analysis.text
        assert client.get(
            feed_paths[1], params={"window_days": 6}, headers=headers
        ).status_code == 422

        used = client.get("/api/v1/integrations/api-keys").json()[0]
        assert used["last_used_at"] is not None
        assert used["is_active"] is True

        # Second pharmacy's key only sees its own data.
        key_b = owner_b_client.post(
            "/api/v1/integrations/api-keys", json={"name": "کلید داروخانه مهر"}
        ).json()
        headers_b = {"Authorization": f"Bearer {key_b['api_key']}"}
        alerts_b = owner_b_client.get(feed_paths[0], headers=headers_b).json()
        assert [row["product_name"] for row in alerts_b["low_stock"]] == [
            "محصول داروخانه ب"
        ]
        analysis_b = owner_b_client.get(feed_paths[1], headers=headers_b).json()
        assert analysis_b["summary"]["active_products"] == 1
        assert "محصول داروخانه الف" not in analysis_b["insights"][0]
        assert [row["product_name"] for row in analysis_b["dead_stock"]] == [
            "محصول داروخانه ب"
        ]

        # Cross-pharmacy revoke and unknown key return 404 without leaking existence.
        assert owner_b_client.post(
            f"/api/v1/integrations/api-keys/{key_id}/revoke"
        ).status_code == 404
        assert client.post(
            f"/api/v1/integrations/api-keys/{uuid4()}/revoke"
        ).status_code == 404

        revoked = client.post(f"/api/v1/integrations/api-keys/{key_id}/revoke")
        assert revoked.status_code == 200, revoked.text
        assert revoked.json()["is_active"] is False
        assert revoked.json()["revoked_at"] is not None
        revoked_at = revoked.json()["revoked_at"]
        again = client.post(f"/api/v1/integrations/api-keys/{key_id}/revoke")
        assert again.status_code == 200
        assert again.json()["revoked_at"] == revoked_at
        for path in feed_paths:
            assert client.get(path, headers=headers).status_code == 401
        assert owner_b_client.get(feed_paths[0], headers=headers_b).status_code == 200


def test_integration_api_key_limit_and_validation(client: TestClient) -> None:
    register_pharmacy(client)
    keys: list[dict] = []
    for index in range(MAX_ACTIVE_API_KEYS_PER_PHARMACY):
        response = client.post(
            "/api/v1/integrations/api-keys", json={"name": f"کلید شماره {index + 1}"}
        )
        assert response.status_code == 201, response.text
        keys.append(response.json())

    over_limit = client.post(
        "/api/v1/integrations/api-keys", json={"name": "کلید اضافه"}
    )
    assert over_limit.status_code == 409
    assert client.post(
        "/api/v1/integrations/api-keys", json={"name": " "}
    ).status_code == 422
    assert client.post(
        "/api/v1/integrations/api-keys", json={"name": "a" * 101}
    ).status_code == 422
    assert len({item["api_key"] for item in keys}) == MAX_ACTIVE_API_KEYS_PER_PHARMACY

    assert client.post(
        f"/api/v1/integrations/api-keys/{keys[0]['id']}/revoke"
    ).status_code == 200
    replacement = client.post(
        "/api/v1/integrations/api-keys", json={"name": "کلید جایگزین"}
    )
    assert replacement.status_code == 201, replacement.text
    listed = client.get("/api/v1/integrations/api-keys").json()
    assert len(listed) == MAX_ACTIVE_API_KEYS_PER_PHARMACY + 1
    assert sum(1 for item in listed if item["is_active"]) == MAX_ACTIVE_API_KEYS_PER_PHARMACY
    assert sum(1 for item in listed if not item["is_active"]) == 1
