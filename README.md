# PharmaMind AI

AI-powered pharmacy management and pharmaceutical intelligence platform, designed
for pharmacies in Iran and built to support future international expansion.

The current milestone is **M4 — Inventory (batches, expiry dates, stock
receiving, counts, adjustments, and movement history)** (version `0.5.0`):

- Pharmacy-owned stock batches identified by product, batch number, and expiry
  date, with an immutable movement history for every quantity change
- Any signed-in pharmacy user (`owner`, `manager`, or `employee`) can view batch
  lists, the inventory summary, and movement history, and can receive stock,
  record physical counts, and make reasoned adjustments
- Staff receive stock against an active product with a batch number, a Jalali
  expiry date (stored as a calendar `DATE`), and a quantity. The same product,
  batch number, and expiry adds to the existing batch; the same batch number
  with a different expiry is rejected with `409`
- Expiry dates before today in Tehran are rejected (`422`), as are receipts for
  archived products (`409`). Batch numbers accept Persian or Latin digits and
  are normalized to Latin digits
- Counts set a batch to the physically counted quantity (0 to 1,000,000),
  including zero-delta counts; adjustments require a non-zero signed delta and
  a mandatory reason. Quantities can never go below zero or above 1,000,000
- Movements are append-only: every receipt, count, and adjustment records the
  batch, quantity delta, resulting quantity, note, user name, role, and UTC
  time. There are no edit or delete routes for batches or movements
- Batch browsing supports search (product name, generic name, barcode, shelf
  location, and batch number; Persian/Latin digits; literal `%`/`_`), expiry
  status filters (`in_stock`, `expiring_soon`, `expired`, `all`), and an
  optional `product_id`
- The dashboard shows real catalog and inventory statistics: active and
  archived products, inventory value based on purchase price (shown in toman),
  low-stock active products (excluding expired batches), and batches expiring
  within 90 days. Unpriced batches are reported separately and never counted as
  zero-value stock
- Cross-pharmacy isolation: every batch, movement, operation, and summary is
  scoped to the signed-in user's pharmacy; another pharmacy's product or batch
  returns `404`
- Responsive, Persian-first RTL inventory UI with Jalali date selectors and
  server-side role enforcement
- Automated backend tests covering inventory operations, validation, expiry
  boundaries, history ordering, summary math, roles, and two-pharmacy isolation

M4 builds on **M3** (product catalog), **M2** (staff accounts, roles, and
cross-pharmacy isolation), **M1** (pharmacy registration, Argon2id passwords,
server-side `HttpOnly` cookie sessions, protected login/logout), and the **M0
foundation** (FastAPI, PostgreSQL, SQLAlchemy, Alembic, React + TypeScript +
Vite, Tailwind CSS, Vazirmatn).

M4 adds one database migration, `6551c1b995d7_create_inventory_batches_and_stock_.py`,
which creates the `inventory_batches` and `stock_movements` tables. No real
patient data is used, and there is no fake sample data in the interface.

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
│   │   │   ├── inventory.py        Stock batches, receiving, counts, adjustments, history, summary
│   │   │   ├── deps.py             Current-user dependency and role checks
│   │   │   └── health.py           Health and database readiness
│   │   ├── core/
│   │   │   ├── config.py           Settings from environment and .env
│   │   │   ├── database.py         SQLAlchemy engine and session factory
│   │   │   ├── inventory.py        Stock quantity limit and near-expiry window
│   │   │   ├── phone.py            Iranian mobile normalization
│   │   │   ├── security.py         Argon2id and session-token helpers
│   │   │   └── text.py             Digit and barcode normalization
│   │   ├── models/                 SQLAlchemy tables
│   │   │   ├── pharmacy.py
│   │   │   ├── user.py
│   │   │   ├── user_session.py
│   │   │   ├── product.py
│   │   │   └── inventory.py        InventoryBatch and StockMovement tables
│   │   ├── schemas/
│   │   │   ├── auth.py             Auth request/response shapes
│   │   │   ├── staff.py            Staff create/update request shapes
│   │   │   ├── products.py         Product create/update/output shapes
│   │   │   └── inventory.py        Inventory request/response shapes
│   │   ├── services/
│   │   │   ├── auth_service.py     Authentication business rules
│   │   │   ├── staff_service.py    Staff rules and tenant isolation
│   │   │   ├── product_service.py  Catalog rules, search, and tenant isolation
│   │   │   └── inventory_service.py  Inventory rules, expiry status, summary math
│   │   └── main.py                 App entry point and security headers
│   ├── alembic/
│   │   └── versions/
│   │       ├── de3aba9328f2_create_pharmacies_users_and_sessions.py
│   │       ├── 2788b5811f34_create_products.py
│   │       └── 6551c1b995d7_create_inventory_batches_and_stock_.py
│   ├── tests/
│   │   ├── conftest.py             Test database safeguards and fixtures
│   │   ├── test_auth.py            Registration, login, sessions, CSRF
│   │   ├── test_staff.py           Staff roles, permissions, isolation
│   │   ├── test_products.py        Catalog CRUD, search, isolation, roles
│   │   ├── test_inventory.py       Batches, expiry, counts, adjustments, summary, roles, isolation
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
│       │   ├── format.ts           Digits, Jalali conversion, toman/IRR, signed quantities
│       │   ├── labels.ts           Persian role labels
│       │   └── styles.ts           Shared form styles
│       ├── pages/
│       │   ├── LoginPage.tsx
│       │   ├── RegisterPage.tsx
│       │   ├── DashboardPage.tsx   Protected workspace dashboard and live stats
│       │   ├── StaffPage.tsx       Owner-only staff management page
│       │   ├── ProductsPage.tsx    Role-aware product catalog and search
│       │   └── InventoryPage.tsx   Batches, receiving, counts, adjustments, history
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

Key packages added in M1 (reused by M2–M4):

- Backend: `argon2-cffi` 25.1.0
- Frontend: `react-router-dom` 7.18.8

M2 and M3 add no new packages. M4 adds `tzdata` 2026.6 to the backend so
`ZoneInfo("Asia/Tehran")` works reliably on Windows and minimal deployments; it
adds no new frontend packages.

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

### Updating an existing earlier checkout to M4

The current machine has already done this. On another computer that previously
had M0, M1, M2, or M3, run from the project root:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
cd ..\frontend
npm install
```

M4 adds the `tzdata` backend timezone package and the `inventory_batches` and
`stock_movements` migration, so these commands confirm dependencies and bring
the database to the M4 schema. The development database has already been
upgraded to `6551c1b995d7`.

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
   number, live API/database status, and real product and inventory statistics:
   active products, inventory value, low-stock active products, and batches
   expiring within 90 days. An empty pharmacy shows zeros, not fake data. The
   owner sees links to **«کاربران و دسترسی‌ها»**, **«محصولات»**, and
   **«موجودی و انبار»**.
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
9. Open **«موجودی و انبار»**. The summary cards show in-stock batches, inventory
   value, low-stock products, and near-expiry batches. In
   **«ثبت دریافت به انبار»**, choose an active product, enter the batch number,
   pick the Jalali expiry date (defaults to one year from today; past dates are
   rejected), quantity, and an optional note, then press
   **«ثبت دریافت در انبار»**.
10. Receiving the same product, batch number, and expiry again adds to the
    existing batch. Using the same batch number with a different expiry is
    rejected. Archived products keep their existing batches and history but
    cannot receive new stock.
11. Use the batch list's **«شمارش»** action to set the physically counted
    quantity and **«اصلاح موجودی»** to add or subtract stock with a mandatory
    reason. Counts, adjustments, and receipts are immediately added to
    **«تاریخچه حرکات انبار»** with the user's name and role; records cannot be
    edited or deleted.
12. Search batches with **«جستجو در بچ‌ها»** and switch between **«دارای موجودی»**,
    **«نزدیک انقضا»**, **«منقضی»**, and **«همه»**. Filter the movement history by
    **«دریافت»**, **«شمارش»**, and **«اصلاح»**.
13. Use **«خروج»** to end the owner session. The server revokes it, not just the
    browser.
14. Log in as the manager or employee with the mobile number and password you
    assigned. A manager can add, edit, archive, and restore products; an
    employee sees the catalog and search read-only. Both manager and employee
    can view inventory and perform receipts, counts, and adjustments. Neither
    sees the staff management link, and visiting `/staff` sends them back to
    `/`.

There are no pre-seeded accounts. Create your own local account through the
registration page. Dashboard and inventory numbers are calculated from the
pharmacy's real catalog, batches, and movements; an empty pharmacy shows zeros
or an empty-state message.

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

## Inventory API (M4)

All inventory endpoints are under `/api/v1/inventory`, require a signed-in
pharmacy user (`owner`, `manager`, or `employee`), and always derive the
pharmacy from the session. Other roles receive `403` with
`شما به این بخش دسترسی ندارید.`; signed-out requests receive `401`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/inventory/batches` | List, filter, or search batches |
| `POST` | `/inventory/receipts` | Receive stock into a new or existing batch (`201`) |
| `POST` | `/inventory/batches/{batch_id}/count` | Set a batch to its counted quantity |
| `POST` | `/inventory/batches/{batch_id}/adjustments` | Add or subtract stock with a mandatory reason |
| `GET` | `/inventory/movements` | Newest-first append-only stock history |
| `GET` | `/inventory/summary` | Real totals used by the dashboard and inventory page |

Important behavior:

- **Batch identity:** an `inventory_batches` row belongs to one pharmacy and
  product and is unique by `(pharmacy_id, product_id, batch_number)`, with
  `quantity_on_hand` always between `0` and `1,000,000`. Expiry is a calendar
  `DATE`; timestamps are UTC.
- **Receipts:** `POST /inventory/receipts` requires `product_id`, `batch_number`
  (1–100 characters, Persian/Latin digits normalized), `expiry_date` (ISO date,
  not before today in Tehran), and `quantity` (1–1,000,000); `note` is optional
  (up to 500 characters). The same product, batch number, and expiry adds to
  the existing batch under a row lock. A different expiry returns `409` with
  `این شماره بچ برای این محصول قبلاً با تاریخ انقضای دیگری ثبت شده است.`.
  Past expiry returns `422` with
  `تاریخ انقضای بچ نمی‌تواند پیش از امروز باشد.`. Archived products return
  `409` with `امکان ثبت دریافت جدید برای محصول بایگانی‌شده وجود ندارد.`.
  Exceeding 1,000,000 returns `409` with
  `حداکثر موجودی هر بچ یک میلیون واحد است.`. Unknown or cross-pharmacy
  products return `404` with `محصول مورد نظر پیدا نشد.`.
- **Counts:** `POST /inventory/batches/{batch_id}/count` accepts
  `counted_quantity` from `0` to `1,000,000` and an optional note. It sets the
  batch to the counted value and always records a `count` movement, including
  when the delta is zero.
- **Adjustments:** `POST /inventory/batches/{batch_id}/adjustments` accepts a
  non-zero signed `quantity_delta` (within ±1,000,000) and a mandatory `note`
  (2–500 characters). A decrease below zero returns `409` with
  `موجودی این بچ برای این مقدار کاهش کافی نیست.`; exceeding 1,000,000 returns
  `409` with `حداکثر موجودی هر بچ یک میلیون واحد است.`. Unknown or
  cross-pharmacy batches return `404` with `بچ مورد نظر پیدا نشد.`. Existing
  batches of archived products remain countable and adjustable.
- **Operation output:** each operation returns `{batch, movement}` with HTTP
  `201` for receipts and `200` for counts and adjustments. Every movement stores
  the batch, product, actor (`performed_by_user_id`), type, `quantity_delta`,
  `quantity_after`, note, and `created_at`. There are no edit or delete routes
  for batches or movements.
- **Batch listing:** `GET /inventory/batches` accepts `search` (up to 100
  characters), `status=in_stock|expiring_soon|expired|all` (default `in_stock`;
  all filters except `all` require quantity > 0), and optional `product_id`.
  `expiring_soon` means expiry from today through 90 days ahead in Tehran;
  `expired` means before today. Search is case-insensitive over product name,
  generic name, barcode, shelf location, and batch number, accepting Persian or
  Latin digits and treating `%`/`_` literally. Results are ordered by expiry
  date, product name, then batch number. Each row reports `expiry_status`
  (`valid`, `expiring_soon`, `expired`), `days_until_expiry`, and
  `product_is_archived`. All matching rows are returned (no pagination yet).
- **Movement history:** `GET /inventory/movements` accepts optional `product_id`,
  `batch_id`, `movement_type=receipt|count|adjustment`, and `limit` from 1 to
  200 (default 50). Results are newest first (`created_at desc, id desc`) and
  include product, batch, and expiry details, delta, resulting quantity, note,
  actor name and role, and UTC time.
- **Summary:** `GET /inventory/summary` returns `in_stock_batches` (quantity > 0),
  `near_expiry_batches` (quantity > 0, expiry today through 90 days),
  `expired_batches` (quantity > 0, expiry before today), `inventory_value_irr`
  (sum of quantity × product `purchase_price_irr` for in-stock batches,
  including expired), `unpriced_batches` (in-stock batches whose product has no
  purchase price and are skipped from the value), `low_stock_products` (active
  products whose sellable quantity, excluding expired batches, is below their
  reorder point), and `near_expiry_days` (`90`).
- **Safety:** responses never include `pharmacy_id` or internal actor IDs, use
  UTC timestamps and `Cache-Control: no-store`, and state-changing requests are
  origin-checked like the other modules.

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

**M4 verification results:**

- Backend tests: **56 passed** (29 M1 tests + 9 M2 staff tests + 9 M3 product
  tests + 9 M4 inventory tests)
- Alembic: the M4 migration
  `6551c1b995d7_create_inventory_batches_and_stock_.py` is applied to both
  databases; both are at `6551c1b995d7` (head), `alembic check` reports no
  pending operations, and a downgrade → upgrade round-trip succeeded on the
  isolated test database
- Frontend lint: **clean**
- Frontend production build: **succeeded**
- Browser flow verified end to end against an isolated test database:
  - Signed-out `/inventory` redirects to `/login`, and the inventory APIs return
    `401`
  - Owner registration → dashboard shows real zero inventory statistics,
    version `0.5.0`, and the updated roadmap (M4 done, alerts/reports/Excel
    next) → empty inventory page shows summary zeros and empty states
  - Receipt form defaults to a Jalali expiry one year ahead, requires an active
    product, and rejects empty fields, a past expiry date, and quantities over
    1,000,000 without creating records
  - Receiving a new batch normalizes Persian batch digits, shows the Jalali
    expiry and day countdown, records a `+` receipt movement, and updates
    summary cards (inventory value in toman, unpriced-batch caption, low-stock
    and near-expiry counts)
  - Receiving the same product, batch number, and expiry reuses the existing
    batch and adds to its quantity; the same batch number with another expiry
    shows the `409` Persian message and changes nothing
  - Archiving a product keeps its batch listed and marked as archived, removes
    it from the receipt selector, and rejects new receipts for it; restoring
    makes it selectable again
  - Counts prefill the current quantity, record negative and zero deltas, and
    update the list and summary; adjustments reject zero, missing reason, and
    overdraw, and record signed increases and decreases
  - Batch search matches Persian/Latin digits, product fields, and literal `%`;
    status tabs filter in-stock, near-expiry, expired, and all; movement history
    tabs filter by receipt, count, and adjustment with newest entries first
  - Owner, manager, and employee each receive receipts/counts/adjustments
    attributed to their name and role on the movement history
  - Inventory responses use `no-store`, omit `pharmacy_id` and internal actor
    IDs, and expose no edit or delete routes for batches or movements
- Role and security checks: automated tests verify that owner, manager, and
  employee can use inventory endpoints while other pharmacy roles receive
  `403`, signed-out requests receive `401`, and cross-origin state-changing
  requests are rejected
- Isolation checks: a second pharmacy sees empty inventory lists, zero summary
  values, and `404` for another pharmacy's product or batch on receipt, count,
  and adjustment
- Dashboard shows live catalog and inventory statistics for every role, with a
  link to the inventory page
- Layout audited at desktop 1440 px and mobile 390 px / 320 px for the owner
  inventory page (including an open action panel), manager and employee views,
  and the dashboard: RTL direction, no horizontal overflow, and no JavaScript
  exceptions

The M1 authentication, M2 staff, and M3 product tests remain in the same
56-test suite. The browser verification used the isolated test database, which
was cleaned afterwards; the development database remains empty at the current
migration.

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

Three migrations exist under `backend/alembic/versions/`:

- `de3aba9328f2_create_pharmacies_users_and_sessions.py` — M1 tables
  `pharmacies`, `users`, and `user_sessions`
- `2788b5811f34_create_products.py` — M3 `products` table with its
  pharmacy+barcode uniqueness constraint, non-negative price/reorder checks, and
  pharmacy/archive index
- `6551c1b995d7_create_inventory_batches_and_stock_.py` — M4
  `inventory_batches` table (pharmacy+product+batch uniqueness, quantity range
  check, pharmacy/product and pharmacy/expiry indexes) and append-only
  `stock_movements` table (type/delta/resulting-quantity checks, foreign keys,
  and query indexes)

M2 did not change the schema. M4's migration has been applied, and both
databases are at revision `6551c1b995d7` (head).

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
- **M4 — Inventory (done):** batches, expiry dates, stock receiving, counts,
  adjustments, append-only movement history, live inventory summary, and
  role-aware inventory page.
- **M5 — Alerts, reports, and Excel export (next):** actionable stock and expiry
  alerts, inventory reports, and validated Excel export/import.
- **M6 — AI analytics and marketplace (planned):** AI-powered inventory
  analysis, supplier management, the B2B marketplace, customer loyalty, and
  authorized external integrations.
- **Hardening and release:** security review, broader tests, deployment
  documentation, and pagination/performance work for larger data sets.

These future phases are intentionally outside the current MVP.
