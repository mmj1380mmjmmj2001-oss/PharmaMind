# PharmaMind AI

AI-powered pharmacy management and pharmaceutical intelligence platform, designed
for pharmacies in Iran and built to support future international expansion.

The current milestone is **M3 — Product catalog (add, edit, archive, and
search)** (version `0.4.0`):

- Pharmacy-owned product catalog with name, optional generic name / active
  ingredient, barcode, category, manufacturer, packaging, unit, shelf location,
  purchase and selling prices, and reorder point
- Any signed-in pharmacy user can search and browse products; pharmacy owners
  and managers can add, edit, archive, and restore products
- Employees get a read-only catalog page, and the API rejects their
  create/edit/archive attempts with `403`
- Barcodes are optional; Persian/Latin digits, spaces, and dashes are accepted
  and normalized to 4–64 digits. Reusing a barcode within the same pharmacy
  returns `409`, including when the existing product is archived
- Prices are entered and displayed in toman and stored as whole-number Iranian
  rials (IRR, ×10 conversion). Empty prices mean "not recorded"
- Products are archived instead of hard-deleted so future stock history and
  reports stay intact; there is no delete endpoint
- Search covers name, generic name, barcode, category, company, packaging,
  unit, and shelf location; it accepts Persian and Latin digits, is
  case-insensitive, and treats `%` and `_` as plain text
- Status tabs show active, archived, or all products; results are ordered by
  name and all matching rows are returned (no pagination yet)
- Cross-pharmacy isolation: catalog queries always use the signed-in user's
  pharmacy; another pharmacy's product returns `404`
- The dashboard shows real active and archived catalog counts; inventory value,
  low-stock, and expiry statistics remain `—` until M4/M5
- Responsive, Persian-first RTL catalog UI with Jalali dates and server-side
  role enforcement
- Automated backend tests covering catalog permissions, validation, barcode
  uniqueness, search, archiving, and two-pharmacy isolation

M3 builds on **M2** (staff accounts, roles, and cross-pharmacy isolation),
**M1** (pharmacy registration, Argon2id passwords, server-side `HttpOnly`
cookie sessions, protected login/logout) and the **M0 foundation** (FastAPI,
PostgreSQL, SQLAlchemy, Alembic, React + TypeScript + Vite, Tailwind CSS,
Vazirmatn).

M3 adds one database migration, `2788b5811f34_create_products.py`, which creates
the `products` table. Stock batches, expiry tracking, and movement history
arrive in M4. No real patient data is used, and there is no fake sample data in
the interface.

For a beginner-friendly explanation of the design, read
[`docs/architecture.md`](docs/architecture.md).

## Project structure

```text
.
├── backend/                        FastAPI application and tests
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth.py             Register, login, logout, current user
│   │   │   ├── staff.py            Owner-only staff management endpoints
│   │   │   ├── products.py         Catalog list/search, create, edit, archive
│   │   │   ├── deps.py             Current-user dependency and role checks
│   │   │   └── health.py           Health and database readiness
│   │   ├── core/
│   │   │   ├── config.py           Settings from environment and .env
│   │   │   ├── database.py         SQLAlchemy engine and session factory
│   │   │   ├── phone.py            Iranian mobile normalization
│   │   │   ├── security.py         Argon2id and session-token helpers
│   │   │   └── text.py             Digit and barcode normalization
│   │   ├── models/                 SQLAlchemy tables
│   │   │   ├── pharmacy.py
│   │   │   ├── user.py
│   │   │   ├── user_session.py
│   │   │   └── product.py
│   │   ├── schemas/
│   │   │   ├── auth.py             Auth request/response shapes
│   │   │   ├── staff.py            Staff create/update request shapes
│   │   │   └── products.py         Product create/update/output shapes
│   │   ├── services/
│   │   │   ├── auth_service.py     Authentication business rules
│   │   │   ├── staff_service.py    Staff rules and tenant isolation
│   │   │   └── product_service.py  Catalog rules, search, and tenant isolation
│   │   └── main.py                 App entry point and security headers
│   ├── alembic/
│   │   └── versions/
│   │       ├── de3aba9328f2_create_pharmacies_users_and_sessions.py
│   │       └── 2788b5811f34_create_products.py
│   ├── tests/
│   │   ├── conftest.py             Test database safeguards and fixtures
│   │   ├── test_auth.py            Registration, login, sessions, CSRF
│   │   ├── test_staff.py           Staff roles, permissions, isolation
│   │   ├── test_products.py        Catalog CRUD, search, isolation, roles
│   │   ├── test_health.py          Health, readiness, security headers
│   │   └── test_phone.py           Mobile normalization cases
│   ├── .env.example                Template for local configuration
│   ├── alembic.ini
│   ├── requirements.txt
│   └── requirements-dev.txt
├── frontend/                       React + TypeScript + Vite interface
│   └── src/
│       ├── auth/
│       │   ├── AuthProvider.tsx    Loads and updates the signed-in user
│       │   ├── RouteGuards.tsx     Protected and public-only routes
│       │   └── useAuth.ts          Auth hook
│       ├── components/             Workspace shell, auth layout, fields, alerts
│       ├── lib/
│       │   ├── api.ts              Typed API client
│       │   ├── app-info.ts         Shared application version
│       │   ├── format.ts           Digits, mobile, Jalali, toman/IRR, barcode
│       │   ├── labels.ts           Persian role labels
│       │   └── styles.ts           Shared form styles
│       ├── pages/
│       │   ├── LoginPage.tsx
│       │   ├── RegisterPage.tsx
│       │   ├── DashboardPage.tsx   Protected workspace dashboard
│       │   ├── StaffPage.tsx       Owner-only staff management page
│       │   └── ProductsPage.tsx    Role-aware product catalog and search
│       ├── App.tsx                 Routes
│       ├── main.tsx                Providers and entry point
│       └── index.css               Tailwind CSS and RTL base styles
├── docs/architecture.md            Architecture and design decisions
├── .editorconfig
├── .gitattributes
├── .gitignore
└── README.md
```

## Tools used

| Tool | Version on the current machine | Purpose |
|---|---|---|
| Git | 2.56.1 | Save and track code changes |
| Node.js + npm | Node 26.15.1, npm 11.21.3 | Run the React frontend |
| Python | 3.12.16 (installed with `uv`) | Run the FastAPI backend |
| PostgreSQL | 16.16 | Store application data |
| `uv` | 0.14.0 | Manage the Python version and packages |

Key packages added in M1 (reused by M2 and M3):

- Backend: `argon2-cffi` 25.1.0
- Frontend: `react-router-dom` 7.18.8

M2 and M3 add no new packages.

On a different Windows 10 computer, install Git, Node.js LTS, Python 3.12, and
PostgreSQL 16 first. `uv` is optional but useful when the official Python
installer download is slow.

## First-time setup on a new computer

These steps are only needed when setting up the project from scratch. The
current machine already has the virtual environment, dependencies, databases,
migrations, and `.env` files configured.

### 1. Start PostgreSQL

Run in PowerShell:

```powershell
Get-Service postgresql-x64-16
```

If the status is not `Running`, start it from Windows Services (or run
`Start-Service postgresql-x64-16` from an Administrator PowerShell).

### 2. Configure the backend environment

```powershell
cd "C:\Users\Server\Documents\Default Project\backend"
Copy-Item .env.example .env
notepad .env
```

Replace every `CHANGE_ME` with the real password for the `pharmamind_app`
database user, then save the file. Never commit `.env`.

The PostgreSQL setup needs two databases owned by `pharmamind_app`:

- `pharmamind` — normal local development
- `pharmamind_test` — automated tests only (its name must end in `_test`)

The `.env.example` template also lists the M1 session settings:
`SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS`, and `ALLOWED_ORIGINS`. The defaults
are suitable for local development.

### 3. Install backend packages

From `backend`:

```powershell
# Only if .venv does not exist yet
py -3.12 -m venv .venv

# Install runtime and test packages into the virtual environment
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt

# Apply database migrations
.\.venv\Scripts\python.exe -m alembic upgrade head
```

Using `.\.venv\Scripts\python.exe` directly avoids PowerShell execution-policy
problems with `Activate.ps1`.

### 4. Install frontend packages

From `frontend`:

```powershell
npm install
```

### Updating an existing earlier checkout to M3

The current machine has already done this. On another computer that previously
had M0, M1, or M2, run from the project root:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
cd ..\frontend
npm install
```

M3 adds no new packages, but it adds the `products` migration, so these
commands confirm dependencies and bring the database to the M3 schema. The
development database has already been upgraded to `2788b5811f34`.

## Run the application in development

Open **two PowerShell windows** and keep both running.

### Window 1 — backend API

```powershell
cd "C:\Users\Server\Documents\Default Project\backend"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Useful addresses:

- Health: <http://127.0.0.1:8000/api/v1/health>
- Database readiness: <http://127.0.0.1:8000/api/v1/ready>
- Interactive API documentation: <http://127.0.0.1:8000/docs>

Expected readiness response:

```json
{"status":"ok","database":"ok"}
```

### Window 2 — frontend

```powershell
cd "C:\Users\Server\Documents\Default Project\frontend"
npm run dev
```

Open <http://localhost:5173> in a browser. The frontend sends `/api` requests
through Vite's development proxy to the backend.

### Try registration, login, staff management, and the product catalog

1. Open <http://localhost:5173>. Because you are not signed in, the app sends
   you to the login page.
2. Choose **«ثبت‌نام داروخانه»** and create a pharmacy with its first owner.
   The owner is signed in automatically after successful registration.
3. The protected dashboard shows the pharmacy name, owner name, role, mobile
   number, live API/database status, and real active/archived product counts.
   The owner sees links to **«کاربران و دسترسی‌ها»** and **«محصولات»**.
4. Open **«کاربران و دسترسی‌ها»** to see the owner account and create a manager
   or employee with a name, mobile number, role, and initial password.
5. Change a staff member's role from the row menu, or use
   **«غیرفعال‌سازی»** to block login and revoke all open sessions for that user.
   **«فعال‌سازی»** allows them to log in again with a fresh session.
6. Open **«محصولات»** from the sidebar or the dashboard button. As the owner (or
   as a manager), add a product with at least a name and unit. Optional fields
   include generic name, barcode, category, company, packaging, shelf location,
   purchase and selling prices in toman, and reorder point. Press
   **«ثبت محصول در کاتالوگ»**.
7. Use **«جستجو در محصولات»** to find products by name, generic name, barcode,
   category, company, packaging, unit, or shelf location; Persian and Latin
   digits both work. Switch between **«فعال»**, **«بایگانی‌شده»**, and **«همه»**
   to filter by archive state. **«به‌روزرسانی»** reloads the list.
8. Use **«ویرایش»** to load a product into the form, change fields, and save.
   **«بایگانی»** removes a product from the active list without deleting it.
   Open the archived tab and use **«بازگردانی»** to restore it.
9. Use **«خروج»** to end the owner session. The server revokes it, not just the
   browser.
10. Log in as the manager or employee with the mobile number and password you
    assigned. A manager can add, edit, archive, and restore products. An
    employee sees the catalog and search but no add, edit, or archive controls.
    Neither role sees the staff management link, and visiting `/staff` sends
    them back to `/`.

There are no pre-seeded accounts. Create your own local account through the
registration page. The interface intentionally shows `—` for inventory
statistics because stock and expiry records do not exist until M4/M5; product
counts on the dashboard are real catalog data.

If the page says a service is disconnected, make sure the backend window is
still running and PostgreSQL is started.

## Authentication API (M1)

All endpoints are under `/api/v1`:

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/auth/register` | Create a pharmacy, its owner, and a login session |
| `POST` | `/auth/login` | Log in with mobile number and password |
| `POST` | `/auth/logout` | Revoke the current session and clear the cookie |
| `GET` | `/auth/me` | Return the signed-in user, or `401` |

Important behavior:

- Accepted mobile formats include `09123456789`, Persian/Arabic digits, spaces,
  dashes, and `+98` / `0098` forms. They are stored canonically as
  `09xxxxxxxxx`.
- Registration always creates an `owner`. Attempts to send fields such as
  `role` or `is_active` are ignored.
- Passwords need at least 8 characters and must include a letter and a digit.
- Failed logins always return the same message, whether the mobile number or
  password was wrong.
- Sessions are stored server-side. Only a SHA-256 hash of the random cookie
  token is kept in the database.
- In development the cookie has `HttpOnly`, `SameSite=Lax`, and `Path=/`. When
  `APP_ENV=production`, it also requires `Secure` (HTTPS).

## Staff API (M2)

All staff endpoints are under `/api/v1`, require a signed-in owner, and always
derive the pharmacy from the session:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/staff` | List users in the owner's pharmacy, with the owner first |
| `POST` | `/staff` | Create an active `manager` or `employee` account |
| `PATCH` | `/staff/{staff_id}` | Change a staff member's `role` and/or `is_active` |

Important behavior:

- Managers, employees, and other non-owner roles receive `403` with
  `شما به این بخش دسترسی ندارید.` on every staff endpoint.
- Signed-out requests receive `401`.
- Only `manager` and `employee` can be created through the staff endpoint.
  Sending roles such as `owner` or `super_admin` is rejected with `422`.
- Extra fields such as `pharmacy_id` or `is_active` in a create request are
  ignored; the account is always created active in the owner's own pharmacy.
- Mobile numbers remain globally unique. Reusing any registered number,
  including one from another pharmacy or another format, returns `409`.
- A user from another pharmacy, or an unknown ID, returns `404` so its
  existence is not revealed. The owner account cannot be changed through these
  endpoints (`403`).
- A role change applies immediately to existing sessions because every request
  resolves the user from the database. Deactivating a user revokes all open
  sessions in the same transaction; reactivation requires a fresh login, and
  old revoked cookies stay invalid.
- Responses use the safe user shape, including `created_at` (UTC) and pharmacy
  summary, and never include passwords or password hashes.

## Product catalog API (M3)

All product endpoints are under `/api/v1`, require a signed-in pharmacy user,
and always derive the pharmacy from the session:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/products` | List or search products in the user's pharmacy |
| `POST` | `/products` | Add a product to the catalog (owner or manager) |
| `PATCH` | `/products/{product_id}` | Edit, archive, or restore a product (owner or manager) |

Important behavior:

- Any signed-in pharmacy user (`owner`, `manager`, `employee`) can list and
  search products. Only `owner` and `manager` can create, edit, archive, or
  restore; employees and other pharmacy roles receive `403` with
  `شما به این بخش دسترسی ندارید.`. Signed-out requests receive `401`.
- `GET /products` accepts optional `search` (up to 100 characters) and
  `status=active|archived|all` (default `active`). Search is case-insensitive
  across `name`, `generic_name`, `barcode`, `category`, `company`, `packaging`,
  `unit`, and `shelf_location`. It accepts Persian or Latin digits and treats
  `%` and `_` as plain text. Results are ordered by name, then creation time;
  all matching rows are returned (no pagination yet).
- `POST /products` requires `name` (2–200 characters). `unit` defaults to
  `عدد`, `reorder_point` defaults to `0`, and `is_archived` starts `false`.
  Optional fields are `generic_name`, `barcode`, `category`, `company`,
  `packaging`, `shelf_location`, `purchase_price_irr`, and
  `selling_price_irr`. Extra fields such as `pharmacy_id` or `is_archived` are
  ignored.
- Prices are whole-number IRR from `0` to `10^15` (the interface accepts toman
  and converts ×10). `reorder_point` is an integer from `0` to `1,000,000`.
  Sending negative values, decimals, or out-of-range numbers returns `422`.
- Barcode is optional. Persian/Latin digits, spaces, and dashes are accepted
  and normalized to digits-only, 4–64 digits. It is unique per pharmacy across
  both active and archived products; reusing one returns `409` with
  `این بارکد قبلاً در این داروخانه ثبت شده است.`. Multiple products without a
  barcode are allowed.
- `PATCH /products/{product_id}` is partial: only fields explicitly sent are
  changed. Sending `null` clears optional fields such as barcode, company, or
  prices; `name`, `unit`, `reorder_point`, and `is_archived` reject `null`. An
  empty body or one containing only unknown fields returns `422`.
- There is no delete route (`DELETE` returns `405`). Products are archived with
  `is_archived: true` and restored with `is_archived: false`, preserving links
  for future inventory history.
- Products from another pharmacy, or unknown IDs, return `404` with
  `محصول مورد نظر پیدا نشد.`. Responses never include `pharmacy_id`, use UTC
  timestamps, and carry `Cache-Control: no-store`; state-changing requests are
  origin-checked like staff and auth requests.

## Run the checks

Backend tests (run from `backend`):

```powershell
.\.venv\Scripts\python.exe -m pytest
```

The tests use `TEST_DATABASE_URL` from `.env` and refuse to run unless the test
database name ends in `_test`. They apply migrations automatically and clean
the test tables around each test.

Frontend checks (run from `frontend`):

```powershell
npm run lint
npm run build
```

**M3 verification results:**

- Backend tests: **47 passed** (29 M1 tests + 9 M2 staff tests + 9 M3 product
  tests)
- Alembic: the M3 migration `2788b5811f34_create_products.py` was applied to
  both databases; both are at `2788b5811f34` (head), `alembic check` reports no
  pending operations, and a downgrade → upgrade round-trip succeeded on the
  isolated test database
- Frontend lint: **clean**
- Frontend production build: **succeeded**
- Browser flow verified end to end against an isolated test database: owner
  registration → dashboard shows real zero counts and empty inventory stats →
  catalog page empty state → empty/invalid form validation → create full,
  minimal, and third products → toman inputs stored as IRR (×10) and shown in
  toman → barcode normalized to digits-only → search by generic name, Persian
  digits, unit, shelf, wildcard characters, and empty-state clear → duplicate
  barcode shows a field error and creates nothing → edit prefills all fields,
  partial save preserves untouched fields, and clears optional fields → cancel
  edit changes nothing → archive, archived tab, restore, and all tab
- Role checks: owner and manager see catalog add/edit/archive controls and can
  use the API; employee sees the catalog and search read-only, receives `403`
  on create and update, and sees no action buttons; manager and employee still
  cannot open `/staff`
- Isolation checks: a second pharmacy sees an empty catalog and empty API
  responses; automated tests cover cross-pharmacy `404` on edit, archive, and
  restore
- Dashboard shows real active and archived product counts with links to the
  catalog for every role; inventory value, low-stock, and expiry cards remain
  `—`
- Layout audited at desktop 1440 px and mobile 390 px / 320 px for owner,
  manager, and employee catalog views and dashboards: RTL direction, no
  horizontal overflow, and no JavaScript exceptions
- Verified `DELETE /products/{id}` is not exposed and responses contain no
  `pharmacy_id`, passwords, or session tokens

The M1 authentication and M2 staff tests remain in the same 47-test suite.

The headless-browser script used for the manual verification is a temporary
testing aid, not part of the application. The committed automated tests are the
pytest suite and frontend lint/build.

## Local secrets and database accounts

- The application connects as `pharmamind_app`, a non-admin role that cannot
  create databases or roles.
- The app database password is stored only in `backend/.env`, which is ignored
  by Git.
- The local PostgreSQL administrator password is stored outside the project at
  `%USERPROFILE%\.pharmamind\postgres_admin_password.txt`.
- Never paste secrets into Git, chat messages, screenshots, or documentation.
- Browser JavaScript never receives the session token: it lives in an
  `HttpOnly` cookie. The app does not store authentication tokens in
  `localStorage` or `sessionStorage`.

## Migrations

Two migrations exist under `backend/alembic/versions/`:

- `de3aba9328f2_create_pharmacies_users_and_sessions.py` — M1 tables
  `pharmacies`, `users`, and `user_sessions`
- `2788b5811f34_create_products.py` — M3 `products` table with its
  pharmacy+barcode uniqueness constraint, non-negative price/reorder checks, and
  pharmacy/archive index

M2 did not change the schema. M3's migration has been applied, and both
databases are at revision `2788b5811f34` (head).

Whenever database models are added or changed in later milestones, create and
apply a migration from `backend`:

```powershell
.\.venv\Scripts\python.exe -m alembic revision --autogenerate -m "describe the change"
.\.venv\Scripts\python.exe -m alembic upgrade head
```

Review every generated migration before applying it.

## Roadmap

- **M0 — Setup and skeleton (done):** tools, project structure, database
  connection, health checks, RTL Persian shell.
- **M1 — Registration and secure login (done):** pharmacy registration, owner
  account, password hashing, server-side cookie sessions, logout, protected
  dashboard.
- **M2 — Staff accounts and permissions (done):** owner-only staff management,
  manager/employee creation, role changes, immediate session revocation on
  deactivation, protected staff page, and cross-pharmacy isolation tests.
- **M3 — Product catalog (done):** pharmacy-owned products, add/edit/archive/
  restore, search and status filters, toman↔IRR prices, barcode rules, and
  role-aware catalog UI.
- **M4 — Inventory (next):** batches, expiry dates, stock receiving, counts,
  adjustments, and movement history.
- **M5 — Dashboard and alerts:** inventory value, low stock, near-expiry items.
- **M6 — Excel and reports:** validated import, export, and inventory reports.
- **M7 — Hardening and release:** security review, broader tests, deployment
  documentation.

Future phases cover AI-powered analytics, supplier management, the B2B
marketplace, customer loyalty, and authorized external integrations. Those
features are intentionally outside the MVP.
