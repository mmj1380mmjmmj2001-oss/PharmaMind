"""Tests for the M3 product catalog, search, archiving, and tenant isolation."""

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.main import app
from app.models import Product, User, UserRole

OWNER_PASSWORD = "OwnerPass123"
STAFF_PASSWORD = "StaffPass123"
OWNER_A_MOBILE = "09120000001"
OWNER_B_MOBILE = "09120000002"
MANAGER_MOBILE = "09121112233"
EMPLOYEE_MOBILE = "09121112244"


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


def staff_payload(*, full_name: str, mobile_number: str, role: str) -> dict[str, str]:
    return {
        "full_name": full_name,
        "mobile_number": mobile_number,
        "password": STAFF_PASSWORD,
        "role": role,
    }


def log_in(client: TestClient, mobile_number: str, password: str):
    return client.post(
        "/api/v1/auth/login",
        json={"mobile_number": mobile_number, "password": password},
    )


def test_owner_creates_and_lists_products_without_exposing_tenant_control(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)
    payload = product_payload(
        name="  استامینوفن ۵۰۰  ",
        barcode="۶۲۶ ۱۲۳۴-۵۶۷۸",
        pharmacy_id=str(uuid4()),
        is_archived=True,
    )

    response = client.post("/api/v1/products", json=payload)
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    product = response.json()
    assert product["name"] == "استامینوفن ۵۰۰"
    assert product["generic_name"] == "Paracetamol"
    assert product["barcode"] == "62612345678"
    assert product["category"] == "قرص"
    assert product["company"] == "داروسازی ایران"
    assert product["packaging"] == "جعبه ۲۰ عددی"
    assert product["unit"] == "عدد"
    assert product["shelf_location"] == "قفسه A-2"
    assert product["purchase_price_irr"] == 85000
    assert product["selling_price_irr"] == 125000
    assert product["reorder_point"] == 10
    assert product["is_archived"] is False
    assert product["created_at"]
    assert product["updated_at"]
    assert "pharmacy_id" not in product
    assert "password" not in product
    assert "password_hash" not in product

    minimal = client.post(
        "/api/v1/products",
        json={"name": "شربت سرفه", "unit": "شیشه"},
    )
    assert minimal.status_code == 201, minimal.text
    minimal_product = minimal.json()
    assert minimal_product["generic_name"] is None
    assert minimal_product["barcode"] is None
    assert minimal_product["category"] is None
    assert minimal_product["company"] is None
    assert minimal_product["packaging"] is None
    assert minimal_product["shelf_location"] is None
    assert minimal_product["purchase_price_irr"] is None
    assert minimal_product["selling_price_irr"] is None
    assert minimal_product["reorder_point"] == 0
    assert minimal_product["is_archived"] is False

    db.expire_all()
    saved_product = db.scalars(
        select(Product).where(Product.name == "استامینوفن ۵۰۰")
    ).one()
    assert saved_product.pharmacy_id == UUID(owner["pharmacy"]["id"])
    assert saved_product.barcode == "62612345678"
    assert saved_product.is_archived is False

    listing = client.get("/api/v1/products")
    assert listing.status_code == 200
    assert listing.headers["cache-control"] == "no-store"
    listed = listing.json()
    assert len(listed) == 2
    assert {item["name"] for item in listed} == {"استامینوفن ۵۰۰", "شربت سرفه"}
    assert all("pharmacy_id" not in item for item in listed)


def test_manager_can_manage_products_and_employee_is_read_only(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)
    manager = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="رضا کریمی",
            mobile_number=MANAGER_MOBILE,
            role="manager",
        ),
    )
    employee = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="مریم احمدی",
            mobile_number=EMPLOYEE_MOBILE,
            role="employee",
        ),
    )
    assert manager.status_code == 201, manager.text
    assert employee.status_code == 201, employee.text

    with TestClient(app) as manager_client, TestClient(app) as employee_client:
        assert log_in(manager_client, MANAGER_MOBILE, STAFF_PASSWORD).status_code == 200
        assert log_in(employee_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200

        created = manager_client.post("/api/v1/products", json=product_payload())
        assert created.status_code == 201, created.text
        product = created.json()

        updated = manager_client.patch(
            f"/api/v1/products/{product['id']}",
            json={"name": "استامینوفن ۵۰۰ milligrams", "selling_price_irr": 135000},
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["name"] == "استامینوفن ۵۰۰ milligrams"
        assert updated.json()["selling_price_irr"] == 135000

        employee_list = employee_client.get("/api/v1/products")
        assert employee_list.status_code == 200
        assert [item["id"] for item in employee_list.json()] == [product["id"]]

        create_attempt = employee_client.post(
            "/api/v1/products",
            json=product_payload(name="محصول غیرمجاز", barcode="99990000"),
        )
        assert create_attempt.status_code == 403
        assert create_attempt.json()["detail"] == "شما به این بخش دسترسی ندارید."

        update_attempt = employee_client.patch(
            f"/api/v1/products/{product['id']}",
            json={"is_archived": True},
        )
        assert update_attempt.status_code == 403
        assert update_attempt.json()["detail"] == "شما به این بخش دسترسی ندارید."

    db.expire_all()
    saved_products = db.scalars(select(Product)).all()
    assert len(saved_products) == 1
    assert saved_products[0].name == "استامینوفن ۵۰۰ milligrams"
    assert saved_products[0].is_archived is False


def test_product_create_and_update_validate_input(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)

    invalid_payloads: list[dict[str, object]] = [
        {"unit": "عدد"},
        {"name": "ا", "unit": "عدد"},
        {"name": "   ", "unit": "عدد"},
        {"name": "محصول", "unit": "   "},
        {"name": "محصول", "unit": "عدد", "barcode": "ABC1234"},
        {"name": "محصول", "unit": "عدد", "barcode": "12"},
        {"name": "محصول", "unit": "عدد", "purchase_price_irr": -1},
        {"name": "محصول", "unit": "عدد", "selling_price_irr": 10**15 + 1},
        {"name": "محصول", "unit": "عدد", "purchase_price_irr": 100.5},
        {"name": "محصول", "unit": "عدد", "reorder_point": -1},
        {"name": "محصول", "unit": "عدد", "reorder_point": 1_000_001},
    ]
    for payload in invalid_payloads:
        assert client.post("/api/v1/products", json=payload).status_code == 422

    db.expire_all()
    assert db.scalars(select(Product)).all() == []

    created = client.post("/api/v1/products", json=product_payload())
    assert created.status_code == 201, created.text
    product = created.json()

    invalid_updates: list[dict[str, object]] = [
        {},
        {"name": None},
        {"unit": None},
        {"reorder_point": None},
        {"is_archived": None},
        {"name": " "},
        {"barcode": "abc"},
        {"purchase_price_irr": -1},
        {"selling_price_irr": 10.5},
        {"reorder_point": 1_000_001},
        {"pharmacy_id": str(uuid4())},
    ]
    for payload in invalid_updates:
        response = client.patch(f"/api/v1/products/{product['id']}", json=payload)
        assert response.status_code == 422, (payload, response.text)

    db.expire_all()
    unchanged = db.scalars(select(Product)).one()
    assert unchanged.name == "استامینوفن ۵۰۰"
    assert unchanged.is_archived is False


def test_duplicate_barcodes_are_rejected_only_within_the_same_pharmacy(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)
    first = client.post("/api/v1/products", json=product_payload())
    assert first.status_code == 201, first.text

    duplicate = client.post(
        "/api/v1/products",
        json=product_payload(name="محصول تکراری", barcode="۶۲۶ ۱۲۳۴ ۵۶۷۸"),
    )
    assert duplicate.status_code == 409
    assert "بارکد" in duplicate.json()["detail"]
    assert "قبلاً" in duplicate.json()["detail"]

    without_barcode_one = client.post(
        "/api/v1/products", json=product_payload(name="محصول بدون بارکد ۱", barcode=None)
    )
    without_barcode_two = client.post(
        "/api/v1/products", json=product_payload(name="محصول بدون بارکد ۲", barcode=None)
    )
    assert without_barcode_one.status_code == 201
    assert without_barcode_two.status_code == 201

    second = client.post(
        "/api/v1/products", json=product_payload(name="محصول دوم", barcode="11112222")
    )
    assert second.status_code == 201, second.text
    update_duplicate = client.patch(
        f"/api/v1/products/{second.json()['id']}",
        json={"barcode": "62612345678"},
    )
    assert update_duplicate.status_code == 409
    assert "بارکد" in update_duplicate.json()["detail"]

    db.expire_all()
    products = db.scalars(select(Product)).all()
    assert len(products) == 4
    saved_second = db.scalars(select(Product).where(Product.id == UUID(second.json()["id"]))).one()
    assert saved_second.barcode == "11112222"

    assert client.post("/api/v1/auth/logout").status_code == 204
    register_owner_b(client)
    same_barcode_other_pharmacy = client.post(
        "/api/v1/products",
        json=product_payload(name="محصول داروخانه دوم", barcode="62612345678"),
    )
    assert same_barcode_other_pharmacy.status_code == 201, same_barcode_other_pharmacy.text


def test_product_update_archive_restore_and_clearing_optional_fields(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)
    created = client.post("/api/v1/products", json=product_payload())
    assert created.status_code == 201, created.text
    product = created.json()

    edited = client.patch(
        f"/api/v1/products/{product['id']}",
        json={
            "name": "استامینوفن ۵۰۰ (ویرایش‌شده)",
            "generic_name": "Acetaminophen",
            "barcode": "62699998888",
            "category": "قرص روکش‌دار",
            "company": "شرکت جدید",
            "packaging": "جعبه ۳۰ عددی",
            "unit": "جعبه",
            "shelf_location": "قفسه B-1",
            "purchase_price_irr": 95000,
            "selling_price_irr": 140000,
            "reorder_point": 15,
            "is_archived": True,
            "pharmacy_id": str(uuid4()),
        },
    )
    assert edited.status_code == 200, edited.text
    edited_product = edited.json()
    assert edited_product["name"] == "استامینوفن ۵۰۰ (ویرایش‌شده)"
    assert edited_product["generic_name"] == "Acetaminophen"
    assert edited_product["barcode"] == "62699998888"
    assert edited_product["category"] == "قرص روکش‌دار"
    assert edited_product["company"] == "شرکت جدید"
    assert edited_product["packaging"] == "جعبه ۳۰ عددی"
    assert edited_product["unit"] == "جعبه"
    assert edited_product["shelf_location"] == "قفسه B-1"
    assert edited_product["purchase_price_irr"] == 95000
    assert edited_product["selling_price_irr"] == 140000
    assert edited_product["reorder_point"] == 15
    assert edited_product["is_archived"] is True

    db.expire_all()
    saved_product = db.scalars(select(Product)).one()
    assert saved_product.pharmacy_id == UUID(owner["pharmacy"]["id"])
    assert saved_product.is_archived is True

    assert client.get("/api/v1/products").json() == []
    archived = client.get("/api/v1/products", params={"status": "archived"})
    assert archived.status_code == 200
    assert [item["id"] for item in archived.json()] == [product["id"]]
    all_products = client.get("/api/v1/products", params={"status": "all"})
    assert [item["id"] for item in all_products.json()] == [product["id"]]
    assert client.get("/api/v1/products", params={"status": "invalid"}).status_code == 422

    cleared = client.patch(
        f"/api/v1/products/{product['id']}",
        json={
            "generic_name": None,
            "barcode": None,
            "category": "   ",
            "company": None,
            "packaging": None,
            "shelf_location": "  ",
            "purchase_price_irr": None,
            "selling_price_irr": None,
        },
    )
    assert cleared.status_code == 200, cleared.text
    cleared_product = cleared.json()
    for field in (
        "generic_name",
        "barcode",
        "category",
        "company",
        "packaging",
        "shelf_location",
        "purchase_price_irr",
        "selling_price_irr",
    ):
        assert cleared_product[field] is None, field
    assert cleared_product["reorder_point"] == 15
    assert cleared_product["is_archived"] is True

    restored = client.patch(
        f"/api/v1/products/{product['id']}",
        json={"is_archived": False},
    )
    assert restored.status_code == 200
    assert restored.json()["is_archived"] is False
    assert [item["id"] for item in client.get("/api/v1/products").json()] == [product["id"]]

    # There is no hard-delete endpoint; archiving is the only removal action.
    assert client.delete(f"/api/v1/products/{product['id']}").status_code == 405
    db.expire_all()
    assert len(db.scalars(select(Product)).all()) == 1


def test_products_are_isolated_between_pharmacies(client: TestClient, db: Session) -> None:
    owner_a = register_owner_a(client)
    created_a = client.post("/api/v1/products", json=product_payload())
    assert created_a.status_code == 201, created_a.text
    product_a = created_a.json()

    assert client.post("/api/v1/auth/logout").status_code == 204
    register_owner_b(client)

    assert client.get("/api/v1/products").json() == []
    assert (
        client.get("/api/v1/products", params={"search": "استامینوفن ۵۰۰"}).json() == []
    )
    assert (
        client.get("/api/v1/products", params={"search": "62612345678"}).json() == []
    )

    update_foreign = client.patch(
        f"/api/v1/products/{product_a['id']}",
        json={"name": "تغییر غیرمجاز", "is_archived": True},
    )
    assert update_foreign.status_code == 404
    assert "پیدا نشد" in update_foreign.json()["detail"]

    created_b = client.post(
        "/api/v1/products",
        json=product_payload(
            name="محصول داروخانه دوم",
            barcode="22223333",
            pharmacy_id=owner_a["pharmacy"]["id"],
        ),
    )
    assert created_b.status_code == 201, created_b.text
    product_b = created_b.json()

    listing_b = client.get("/api/v1/products")
    assert [item["id"] for item in listing_b.json()] == [product_b["id"]]

    db.expire_all()
    saved_a = db.scalars(select(Product).where(Product.id == UUID(product_a["id"]))).one()
    saved_b = db.scalars(select(Product).where(Product.id == UUID(product_b["id"]))).one()
    assert saved_a.name == "استامینوفن ۵۰۰"
    assert saved_a.is_archived is False
    assert saved_a.pharmacy_id == UUID(owner_a["pharmacy"]["id"])
    assert saved_b.pharmacy_id != saved_a.pharmacy_id

    assert client.post("/api/v1/auth/logout").status_code == 204
    assert log_in(client, OWNER_A_MOBILE, OWNER_PASSWORD).status_code == 200
    listing_a = client.get("/api/v1/products")
    assert [item["id"] for item in listing_a.json()] == [product_a["id"]]


def test_product_search_across_fields_status_and_special_characters(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)

    vitamin_c = client.post(
        "/api/v1/products",
        json=product_payload(
            name="ویتامین C 500",
            generic_name="Ascorbic Acid",
            barcode="626000111222",
            category="قرص جوشان",
            company="DarouPakhsh",
            packaging="تیوب ۲۰ عددی",
            unit="تیوب",
            shelf_location="قفسه ۳",
        ),
    ).json()
    syrup = client.post(
        "/api/v1/products",
        json=product_payload(
            name="شربت سرماخوردگی",
            generic_name="Paracetamol Syrup",
            barcode="626000111333",
            category="شربت",
            company="شرکت البرز",
            packaging="شیشه ۶۰ میلی‌لیتری",
            unit="شیشه",
            shelf_location="یخچال",
        ),
    ).json()
    archived_d = client.post(
        "/api/v1/products",
        json=product_payload(
            name="ویتامین D3",
            generic_name="Cholecalciferol",
            barcode="626000111444",
            category="قطره",
            company="شرکت آلفا",
            packaging="قطره‌چکان ۱۵ میلی‌لیتری",
            unit="قطره‌چکان",
            shelf_location="قفسه ۱",
        ),
    ).json()
    archived_response = client.patch(
        f"/api/v1/products/{archived_d['id']}",
        json={"is_archived": True},
    )
    assert archived_response.status_code == 200

    def search(term: str, status: str = "active") -> list[str]:
        response = client.get(
            "/api/v1/products",
            params={"search": term, "status": status},
        )
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()]

    assert search("ویتامین") == [vitamin_c["id"]]
    assert search("ویتامین", "archived") == [archived_d["id"]]
    assert set(search("ویتامین", "all")) == {vitamin_c["id"], archived_d["id"]}
    assert search("ascorbic") == [vitamin_c["id"]]
    assert search("daroupakhsh") == [vitamin_c["id"]]
    assert search("Paracetamol") == [syrup["id"]]
    assert search("۶۲۶۰۰۰۱۱۱۳۳۳") == [syrup["id"]]
    assert search("626000111444") == []
    assert search("626000111444", "archived") == [archived_d["id"]]
    assert search("یخچال") == [syrup["id"]]
    assert search("تیوب") == [vitamin_c["id"]]
    assert search("قرص") == [vitamin_c["id"]]
    assert search("قطره") == []
    assert search("قطره", "archived") == [archived_d["id"]]
    assert search("شربت") == [syrup["id"]]
    assert set(search("   ")) == {vitamin_c["id"], syrup["id"]}
    assert search("%") == []
    assert search("_") == []
    assert search("%", "all") == []
    assert client.get("/api/v1/products", params={"search": "x" * 101}).status_code == 422

    db.expire_all()
    assert len(db.scalars(select(Product)).all()) == 3


def test_product_endpoints_require_auth_and_reject_cross_origin_mutations(
    client: TestClient, db: Session
) -> None:
    target_id = uuid4()
    assert client.get("/api/v1/products").status_code == 401
    assert client.post("/api/v1/products", json=product_payload()).status_code == 401
    assert (
        client.patch(f"/api/v1/products/{target_id}", json={"is_archived": True}).status_code
        == 401
    )

    register_owner_a(client)

    blocked_create = client.post(
        "/api/v1/products",
        json=product_payload(),
        headers={"Origin": "https://evil.example"},
    )
    assert blocked_create.status_code == 403
    assert "مبدأ نامعتبر" in blocked_create.json()["detail"]
    db.expire_all()
    assert db.scalars(select(Product)).all() == []

    created = client.post("/api/v1/products", json=product_payload())
    assert created.status_code == 201
    product = created.json()

    blocked_update = client.patch(
        f"/api/v1/products/{product['id']}",
        json={"name": "تغییر غیرمجاز", "is_archived": True},
        headers={"Origin": "https://evil.example"},
    )
    assert blocked_update.status_code == 403
    assert "مبدأ نامعتبر" in blocked_update.json()["detail"]

    db.expire_all()
    saved_product = db.scalars(select(Product)).one()
    assert saved_product.name == "استامینوفن ۵۰۰"
    assert saved_product.is_archived is False
    assert db.scalars(select(User)).one().role.value == "owner"


def test_product_access_is_limited_to_pharmacy_staff_roles(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)
    created = client.post("/api/v1/products", json=product_payload())
    assert created.status_code == 201, created.text
    product = created.json()

    distributor = User(
        pharmacy_id=UUID(owner["pharmacy"]["id"]),
        full_name="نماینده پخش",
        mobile_number="09123334455",
        password_hash=hash_password(STAFF_PASSWORD),
        role=UserRole.DISTRIBUTOR,
        is_active=True,
    )
    db.add(distributor)
    db.commit()

    assert client.post("/api/v1/auth/logout").status_code == 204
    assert log_in(client, distributor.mobile_number, STAFF_PASSWORD).status_code == 200

    listing = client.get("/api/v1/products")
    assert listing.status_code == 403
    assert listing.json()["detail"] == "شما به این بخش دسترسی ندارید."

    create_attempt = client.post(
        "/api/v1/products",
        json=product_payload(name="محصول غیرمجاز", barcode="77778888"),
    )
    assert create_attempt.status_code == 403
    assert create_attempt.json()["detail"] == "شما به این بخش دسترسی ندارید."

    update_attempt = client.patch(
        f"/api/v1/products/{product['id']}", json={"is_archived": True}
    )
    assert update_attempt.status_code == 403
    assert update_attempt.json()["detail"] == "شما به این بخش دسترسی ندارید."

    db.expire_all()
    saved_products = db.scalars(select(Product)).all()
    assert len(saved_products) == 1
    assert saved_products[0].is_archived is False
