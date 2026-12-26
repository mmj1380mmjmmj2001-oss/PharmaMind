"""Tests for owner-managed staff accounts, permissions, and tenant isolation."""

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.main import app
from app.models import User, UserRole, UserSession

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
    password: str = OWNER_PASSWORD,
) -> dict:
    response = client.post(
        "/api/v1/auth/register",
        json={
            "pharmacy_name": pharmacy_name,
            "owner_full_name": owner_full_name,
            "mobile_number": mobile_number,
            "password": password,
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


def staff_payload(**overrides: object) -> dict[str, object]:
    return {
        "full_name": "رضا کریمی",
        "mobile_number": MANAGER_MOBILE,
        "password": STAFF_PASSWORD,
        "role": "manager",
        **overrides,
    }


def log_in(client: TestClient, mobile_number: str, password: str):
    return client.post(
        "/api/v1/auth/login",
        json={"mobile_number": mobile_number, "password": password},
    )


def test_owner_creates_and_lists_staff_without_exposing_secrets(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)

    manager_response = client.post(
        "/api/v1/staff",
        json=staff_payload(mobile_number="+98 912 111 2233"),
    )
    assert manager_response.status_code == 201, manager_response.text
    manager = manager_response.json()
    assert manager["full_name"] == "رضا کریمی"
    assert manager["mobile_number"] == MANAGER_MOBILE
    assert manager["role"] == "manager"
    assert manager["is_active"] is True
    assert manager["pharmacy"]["id"] == owner["pharmacy"]["id"]
    assert manager["created_at"]

    employee_response = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="مریم احمدی",
            mobile_number="۰۹۱۲۱۱۱۲۲۴۴",
            role="employee",
        ),
    )
    assert employee_response.status_code == 201, employee_response.text
    employee = employee_response.json()
    assert employee["role"] == "employee"

    for response in (manager_response, employee_response):
        body = response.text
        assert "password" not in response.json()
        assert "password_hash" not in response.json()
        assert STAFF_PASSWORD not in body

    db.expire_all()
    users = db.scalars(select(User).order_by(User.created_at)).all()
    assert len(users) == 3

    saved_manager = db.scalars(select(User).where(User.mobile_number == MANAGER_MOBILE)).one()
    assert saved_manager.pharmacy_id == UUID(owner["pharmacy"]["id"])
    assert saved_manager.role is UserRole.MANAGER
    assert saved_manager.is_active is True
    assert saved_manager.password_hash != STAFF_PASSWORD
    assert saved_manager.password_hash.startswith("$argon2id$")
    assert verify_password(saved_manager.password_hash, STAFF_PASSWORD)

    listing = client.get("/api/v1/staff")
    assert listing.status_code == 200
    assert listing.headers["cache-control"] == "no-store"

    staff_list = listing.json()
    assert [member["role"] for member in staff_list][0] == "owner"
    assert {member["role"] for member in staff_list} == {"owner", "manager", "employee"}
    assert {member["mobile_number"] for member in staff_list} == {
        OWNER_A_MOBILE,
        MANAGER_MOBILE,
        EMPLOYEE_MOBILE,
    }
    assert all(member["pharmacy"]["id"] == owner["pharmacy"]["id"] for member in staff_list)
    assert "password" not in listing.text
    assert "password_hash" not in listing.text
    assert STAFF_PASSWORD not in listing.text


def test_duplicate_mobile_is_rejected_for_staff_in_another_pharmacy(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)
    assert client.post("/api/v1/staff", json=staff_payload()).status_code == 201

    assert client.post("/api/v1/auth/logout").status_code == 204
    register_owner_b(client)

    duplicate = client.post(
        "/api/v1/staff",
        json=staff_payload(full_name="کاربر تکراری", mobile_number="+98 912 111 2233"),
    )

    assert duplicate.status_code == 409
    assert "قبلاً" in duplicate.json()["detail"]
    db.expire_all()
    assert len(db.scalars(select(User)).all()) == 3
    manager = db.scalars(select(User).where(User.mobile_number == MANAGER_MOBILE)).one()
    assert manager.pharmacy.name == "داروخانه سلامت"


def test_staff_creation_validates_input_and_ignores_privilege_fields(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)

    invalid_payloads = [
        staff_payload(mobile_number="12345"),
        staff_payload(password="abcdefgh"),
        staff_payload(password="short1"),
        staff_payload(role="owner"),
        staff_payload(role="super_admin"),
        staff_payload(role="manager", full_name=" "),
    ]
    invalid_payloads.append(
        {key: value for key, value in staff_payload().items() if key != "role"}
    )

    for payload in invalid_payloads:
        assert client.post("/api/v1/staff", json=payload).status_code == 422

    db.expire_all()
    assert len(db.scalars(select(User)).all()) == 1

    # Extra fields cannot select another pharmacy, role, or active state.
    created = client.post(
        "/api/v1/staff",
        json=staff_payload(
            role="employee",
            is_active=False,
            pharmacy_id=str(uuid4()),
        ),
    )
    assert created.status_code == 201, created.text
    employee = created.json()
    assert employee["role"] == "employee"
    assert employee["is_active"] is True
    assert employee["pharmacy"]["id"] == owner["pharmacy"]["id"]

    db.expire_all()
    saved_employee = db.scalars(select(User).where(User.mobile_number == MANAGER_MOBILE)).one()
    assert saved_employee.pharmacy_id == UUID(owner["pharmacy"]["id"])
    assert saved_employee.role is UserRole.EMPLOYEE
    assert saved_employee.is_active is True

    invalid_updates: list[dict[str, object]] = [
        {},
        {"role": None},
        {"is_active": None},
        {"role": "owner"},
        {"role": "super_admin"},
        {"pharmacy_id": str(uuid4())},
    ]
    for payload in invalid_updates:
        response = client.patch(f"/api/v1/staff/{employee['id']}", json=payload)
        assert response.status_code == 422

    db.expire_all()
    unchanged = db.scalars(select(User).where(User.mobile_number == MANAGER_MOBILE)).one()
    assert unchanged.role is UserRole.EMPLOYEE
    assert unchanged.is_active is True


def test_manager_and_employee_cannot_use_staff_endpoints(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)
    manager = client.post(
        "/api/v1/staff",
        json=staff_payload(),
    ).json()
    employee = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="مریم احمدی",
            mobile_number=EMPLOYEE_MOBILE,
            role="employee",
        ),
    ).json()

    attempts = [
        (MANAGER_MOBILE, manager["id"], manager["id"]),
        (EMPLOYEE_MOBILE, owner["id"], employee["id"]),
    ]
    for mobile, target_a, target_b in attempts:
        login_response = log_in(client, mobile, STAFF_PASSWORD)
        assert login_response.status_code == 200

        listing = client.get("/api/v1/staff")
        assert listing.status_code == 403
        assert "دسترسی ندارید" in listing.json()["detail"]

        create_attempt = client.post(
            "/api/v1/staff",
            json=staff_payload(
                full_name="کاربر غیرمجاز",
                mobile_number="09123334455",
                role="employee",
            ),
        )
        assert create_attempt.status_code == 403

        for target_id in (target_a, target_b):
            update_attempt = client.patch(
                f"/api/v1/staff/{target_id}",
                json={"role": "employee", "is_active": True},
            )
            assert update_attempt.status_code == 403

    db.expire_all()
    users = db.scalars(select(User)).all()
    assert len(users) == 3
    assert db.scalars(select(User).where(User.mobile_number == "09123334455")).one_or_none() is None
    saved_manager = db.scalars(select(User).where(User.mobile_number == MANAGER_MOBILE)).one()
    saved_employee = db.scalars(select(User).where(User.mobile_number == EMPLOYEE_MOBILE)).one()
    assert saved_manager.role is UserRole.MANAGER
    assert saved_employee.role is UserRole.EMPLOYEE
    assert saved_manager.is_active is True
    assert saved_employee.is_active is True


def test_owner_account_cannot_be_changed_through_staff_endpoints(
    client: TestClient, db: Session
) -> None:
    owner = register_owner_a(client)

    demote_attempt = client.patch(
        f"/api/v1/staff/{owner['id']}",
        json={"role": "manager"},
    )
    deactivate_attempt = client.patch(
        f"/api/v1/staff/{owner['id']}",
        json={"is_active": False},
    )

    assert demote_attempt.status_code == 403
    assert "مالک" in demote_attempt.json()["detail"]
    assert deactivate_attempt.status_code == 403

    current_user = client.get("/api/v1/auth/me")
    assert current_user.status_code == 200
    assert current_user.json()["role"] == "owner"
    assert current_user.json()["is_active"] is True

    db.expire_all()
    saved_owner = db.scalars(select(User).where(User.mobile_number == OWNER_A_MOBILE)).one()
    assert saved_owner.role is UserRole.OWNER
    assert saved_owner.is_active is True


def test_staff_deactivation_revokes_sessions_and_role_changes_apply_immediately(
    client: TestClient, db: Session
) -> None:
    register_owner_a(client)
    employee = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="مریم احمدی",
            mobile_number=EMPLOYEE_MOBILE,
            role="employee",
        ),
    ).json()
    employee_id = employee["id"]

    with TestClient(app) as staff_client:
        assert log_in(staff_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        # A second login keeps two active server-side sessions for this user.
        assert log_in(staff_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        assert staff_client.get("/api/v1/auth/me").status_code == 200

        db.expire_all()
        sessions = db.scalars(
            select(UserSession).where(UserSession.user_id == UUID(employee_id))
        ).all()
        assert len(sessions) == 2
        assert all(session.revoked_at is None for session in sessions)

        promoted = client.patch(
            f"/api/v1/staff/{employee_id}",
            json={"role": "manager"},
        )
        assert promoted.status_code == 200, promoted.text
        assert promoted.json()["role"] == "manager"
        assert promoted.json()["is_active"] is True

        # Existing session remains valid and sees the new role immediately.
        current_user = staff_client.get("/api/v1/auth/me")
        assert current_user.status_code == 200
        assert current_user.json()["role"] == "manager"
        assert staff_client.get("/api/v1/staff").status_code == 403

        deactivated = client.patch(
            f"/api/v1/staff/{employee_id}",
            json={"is_active": False},
        )
        assert deactivated.status_code == 200, deactivated.text
        assert deactivated.json()["is_active"] is False

        assert staff_client.get("/api/v1/auth/me").status_code == 401
        blocked_login = log_in(staff_client, EMPLOYEE_MOBILE, STAFF_PASSWORD)
        assert blocked_login.status_code == 401
        assert blocked_login.json()["detail"] == "شماره موبایل یا رمز عبور نادرست است."

        db.expire_all()
        sessions = db.scalars(
            select(UserSession).where(UserSession.user_id == UUID(employee_id))
        ).all()
        assert len(sessions) == 2
        assert all(session.revoked_at is not None for session in sessions)

        # Deactivating staff never affects the owner's own session.
        assert client.get("/api/v1/auth/me").status_code == 200

        reactivated = client.patch(
            f"/api/v1/staff/{employee_id}",
            json={"is_active": True},
        )
        assert reactivated.status_code == 200
        assert reactivated.json()["is_active"] is True
        assert reactivated.json()["role"] == "manager"

        # Old revoked sessions stay invalid after reactivation.
        assert staff_client.get("/api/v1/auth/me").status_code == 401

        fresh_login = log_in(staff_client, EMPLOYEE_MOBILE, STAFF_PASSWORD)
        assert fresh_login.status_code == 200
        assert fresh_login.json()["role"] == "manager"
        assert staff_client.get("/api/v1/auth/me").status_code == 200
        assert staff_client.get("/api/v1/staff").status_code == 403


def test_pharmacies_are_isolated_for_staff_listing_and_updates(
    client: TestClient, db: Session
) -> None:
    owner_a = register_owner_a(client)
    employee_a = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="مریم احمدی",
            mobile_number=EMPLOYEE_MOBILE,
            role="employee",
        ),
    ).json()

    assert client.post("/api/v1/auth/logout").status_code == 204
    owner_b = register_owner_b(client)

    listing_b = client.get("/api/v1/staff")
    assert listing_b.status_code == 200
    assert [member["id"] for member in listing_b.json()] == [owner_b["id"]]
    assert all(member["id"] != employee_a["id"] for member in listing_b.json())

    update_a_employee = client.patch(
        f"/api/v1/staff/{employee_a['id']}",
        json={"role": "manager", "is_active": False},
    )
    assert update_a_employee.status_code == 404
    assert "پیدا نشد" in update_a_employee.json()["detail"]

    update_a_owner = client.patch(
        f"/api/v1/staff/{owner_a['id']}",
        json={"is_active": False},
    )
    assert update_a_owner.status_code == 404

    # A request body cannot choose another pharmacy for a new staff account.
    employee_b_response = client.post(
        "/api/v1/staff",
        json=staff_payload(
            full_name="حسن نوری",
            mobile_number="09121112255",
            role="employee",
            pharmacy_id=owner_a["pharmacy"]["id"],
        ),
    )
    assert employee_b_response.status_code == 201, employee_b_response.text
    employee_b = employee_b_response.json()
    assert employee_b["pharmacy"]["id"] == owner_b["pharmacy"]["id"]
    assert employee_b["pharmacy"]["id"] != owner_a["pharmacy"]["id"]

    db.expire_all()
    saved_employee_a = db.scalars(select(User).where(User.id == UUID(employee_a["id"]))).one()
    assert saved_employee_a.role is UserRole.EMPLOYEE
    assert saved_employee_a.is_active is True
    assert saved_employee_a.pharmacy_id == UUID(owner_a["pharmacy"]["id"])

    saved_employee_b = db.scalars(select(User).where(User.id == UUID(employee_b["id"]))).one()
    assert saved_employee_b.pharmacy_id == UUID(owner_b["pharmacy"]["id"])

    listing_b = client.get("/api/v1/staff")
    assert {member["id"] for member in listing_b.json()} == {owner_b["id"], employee_b["id"]}
    assert owner_a["id"] not in {member["id"] for member in listing_b.json()}

    # Pharmacy A's staff account is still usable and still not allowed to manage staff.
    with TestClient(app) as staff_client:
        assert log_in(staff_client, EMPLOYEE_MOBILE, STAFF_PASSWORD).status_code == 200
        me_response = staff_client.get("/api/v1/auth/me")
        assert me_response.status_code == 200
        assert me_response.json()["pharmacy"]["id"] == owner_a["pharmacy"]["id"]
        assert staff_client.get("/api/v1/staff").status_code == 403


def test_staff_endpoints_require_authentication(client: TestClient) -> None:
    target_id = uuid4()

    assert client.get("/api/v1/staff").status_code == 401
    assert client.post("/api/v1/staff", json=staff_payload()).status_code == 401
    assert (
        client.patch(f"/api/v1/staff/{target_id}", json={"role": "manager"}).status_code
        == 401
    )


def test_cross_origin_staff_creation_is_rejected(client: TestClient, db: Session) -> None:
    register_owner_a(client)

    response = client.post(
        "/api/v1/staff",
        json=staff_payload(),
        headers={"Origin": "https://evil.example"},
    )

    assert response.status_code == 403
    assert "مبدأ نامعتبر" in response.json()["detail"]
    db.expire_all()
    assert len(db.scalars(select(User)).all()) == 1
