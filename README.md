# PharmaMind AI

AI-powered pharmacy management and pharmaceutical intelligence platform, designed
for pharmacies in Iran and built to support future international expansion.

The current milestone is **M5 — Alerts, reports, and Excel export/import**
(version `0.6.0`):

- Actionable inventory alerts from real data: active products whose sellable
  quantity (excluding expired batches) is below their reorder point, in-stock
  batches already expired, and in-stock batches expiring today through 90 days
  ahead in Tehran. Any signed-in pharmacy user (`owner`, `manager`, or
  `employee`) can read them
- Inventory reports for **owner** and **manager** (`ReportAuth`): valuation
  grouped by product (total, sellable, expired, near-expiry quantities and IRR
  value from purchase price), and a movement report with totals for a Tehran
  calendar date range (default last 30 days including today; at most 366 days)
- Real `.xlsx` exports via `openpyxl`: valuation, filtered batches (search,
  expiry state, optional product), and movements for a date range. Workbooks
  use RTL sheet views, Persian headers, Tahoma font, Jalali dates, toman
  prices, `#,##0` numeric formatting, summary sheets for valuation/movements,
  and fixed ASCII filenames. User-entered strings are written as plain text,
  never as formulas
- Downloadable Persian product import template and a validated product import
  endpoint for owner/manager. Only `.xlsx` files up to 2 MiB with at most 500
  product rows are accepted. Headers must match the 11-column template (in any
  column order, ignoring extra spaces, Arabic/Persian yeh/kaf variants, and
  ZWNJ differences). All rows are validated before anything is written; one
  transaction imports every product or none. Errors are Persian and include
  row numbers, with at most 20 error messages plus a truncation notice.
  Barcodes repeated in the file or already in the pharmacy are rejected, unit
  defaults to `عدد`, prices are entered in toman and stored as IRR (×10), and
  blank rows are skipped
- Import hardening: `defusedxml` is installed and used by `openpyxl` when
  available, and uploaded ZIP archives are rejected before XML parsing when
  they contain more than 500 entries or more than 20 MiB of uncompressed data
- Responsive, Persian-first RTL reports page at `/reports`: alerts for all
  staff; valuation, movements, exports, template, and import for owner/manager;
  employees see only alerts plus an access note. Jalali date selectors, client
  validation, loading/error/empty states, and no fabricated data
- Cross-pharmacy isolation on every alert, report, export, and import; RBAC is
  enforced server-side, and signed-out requests receive `401`
- Automated backend tests cover alert math and ordering, valuation/movement
  reports, Tehran date boundaries, Excel exports and formula safety, template
  round-trip, import validation/atomicity/size and archive limits, roles, CSRF
  origin checks, and two-pharmacy isolation

M5 builds on **M4** (inventory batches, expiry tracking, receiving, counts,
adjustments, and append-only movement history), **M3** (product catalog), **M2**
(staff accounts, roles, and cross-pharmacy isolation), **M1** (pharmacy
registration, Argon2id passwords, server-side `HttpOnly` cookie sessions,
protected login/logout), and the **M0 foundation** (FastAPI, PostgreSQL,
SQLAlchemy, Alembic, React + TypeScript + Vite, Tailwind CSS, Vazirmatn).

M5 adds no database schema change or migration. The current migration remains
`6551c1b995d7_create_inventory_batches_and_stock_.py` from M4; both local
databases are at that head. No real patient data is used, and there is no fake
sample data in the interface.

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
│   │   │   ├── inventory.py        Stock batches, receiving, counts, adjustments, history, summary, alerts
│   │   │   ├── reports.py          Valuation/movement reports, Excel exports, template, product import
│   │   │   ├── deps.py             Current-user dependency and role checks (including ReportAuth)
│   │   │   └── health.py           Health and database readiness
│   │   ├── core/
│   │   │   ├── config.py           Settings from environment and .env
│   │   │   ├── database.py         SQLAlchemy engine and session factory
│   │   │   ├── inventory.py        Stock quantity limit and near-expiry window
│   │   │   ├── jalali.py           Pure-Python Jalali date formatting helpers
│   │   │   ├── phone.py            Iranian mobile normalization
│   │   │   ├── reports.py          Report/import limits and template columns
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
│   │   │   ├── inventory.py        Inventory request/response shapes
│   │   │   └── reports.py          Alert, report, and import result shapes
│   │   ├── services/
│   │   │   ├── auth_service.py     Authentication business rules
│   │   │   ├── staff_service.py    Staff rules and tenant isolation
│   │   │   ├── product_service.py  Catalog rules, search, and tenant isolation
│   │   │   ├── inventory_service.py  Inventory rules, expiry status, summary math
│   │   │   ├── report_service.py   Alerts, valuation, movements, validated import
│   │   │   └── excel_service.py    RTL Persian Excel workbooks and template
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
│   │   ├── test_reports.py         Alerts, reports, Excel exports, import validation, roles, isolation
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
│       │   ├── api.ts              Typed API client, uploads and file downloads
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
│       │   ├── InventoryPage.tsx   Batches, receiving, counts, adjustments, history
│       │   └── ReportsPage.tsx     Alerts, reports, Excel exports, template, product import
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

Key packages added in M1 (reused by M2–M5):

- Backend: `argon2-cffi` 25.1.0
- Frontend: `react-router-dom` 7.18.8

M2 and M3 add no new packages. M4 adds `tzdata` 2026.6 to the backend so
`ZoneInfo("Asia/Tehran")` works reliably on Windows and minimal deployments; it
adds no new frontend packages. M5 adds these backend packages and no new
frontend packages:

- `openpyxl` 3.1.5 and its dependency `et-xmlfile` 2.0.0 — build and read Excel
  workbooks
- `python-multipart` 0.0.37 — parse multipart file uploads in FastAPI
- `defusedxml` 0.7.1 — hardened XML parsing; `openpyxl` detects and uses it
  automatically to reduce XML attack risk when reading uploaded workbooks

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

### Updating an existing earlier checkout to M5

The current machine has already done this. On another computer that previously
had M0, M1, M2, M3, or M4, run from the project root:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
cd ..\frontend
npm install
```

M5 adds `openpyxl`, `python-multipart`, and `defusedxml` to the backend, so
installing `requirements.txt` makes the report and import endpoints available.
M5 has no schema migration; the database remains at M4 revision
`6551c1b995d7`, which the development database has already applied.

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
13. Open **«گزارش‌ها»** from the sidebar (or the dashboard button) to reach
    **«هشدارها و گزارش‌ها»**. The default **«هشدارهای موجودی»** tab shows real
    low-stock active products (sellable stock excluding expired batches versus
    reorder point), expired in-stock batches, and batches expiring today
    through 90 days ahead, with Jalali expiry dates and day counts.
14. Owners and managers also see **«ارزش موجودی»**, **«حرکات انبار»**, and
    **«خروجی اکسل و ورود محصولات»**. The valuation tab groups in-stock batches
    by product with quantities and toman value; products without a purchase
    price are shown as «ثبت نشده» and counted separately. The movements tab
    defaults to the last 30 days, lets you pick a Jalali start/end range (at
    most 366 days, start not after end), and shows summary totals plus
    newest-first movements.
15. In **«خروجی اکسل و ورود محصولات»**, download the valuation workbook, the
    batch workbook (optionally filtered by search and expiry status), and the
    movement workbook for the range selected in the movements tab. Files open
    in Excel with RTL sheets, Persian headers, Jalali dates, and toman values.
16. Download **«قالب اکسل محصولات»**, fill rows with at least a product name,
    and choose the `.xlsx` file under **«فایل اکسل محصولات»** using
    **«انتخاب فایل اکسل»**, then press **«ورود محصولات»**. Validation failures
    appear as Persian messages with row numbers, and nothing is imported. A
    valid file imports all rows at once; the success notice shows the count and
    alerts/reports refresh automatically.
17. Use **«خروج»** to end the owner session. The server revokes it, not just the
    browser.
18. Log in as the manager or employee with the mobile number and password you
    assigned. A manager can add, edit, archive, and restore products, use all
    inventory operations, and open every reports tab (alerts, valuation,
    movements, Excel export/import). An employee sees the catalog and search
    read-only, can view inventory and perform receipts/counts/adjustments, and
    on `/reports` sees only **«هشدارهای موجودی»** with a note that reports and
    Excel are limited to owners and managers. Direct report/export/import API
    calls as an employee return `403`. Neither manager nor employee sees the
    staff management link, and visiting `/staff` sends them back to `/`.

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

## Alerts, reports, and Excel API (M5)

Alerts are an `InventoryAuth` endpoint, so any signed-in pharmacy user
(`owner`, `manager`, or `employee`) can read them. Every route under
`/api/v1/reports` requires `ReportAuth` (`owner` or `manager`); employees and
other pharmacy roles receive `403` with `شما به این بخش دسترسی ندارید.`, and
signed-out requests receive `401`. Every query derives the pharmacy from the
session.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/inventory/alerts` | Low-stock, expired, and near-expiry alerts |
| `GET` | `/reports/valuation` | Inventory valuation grouped by product |
| `GET` | `/reports/movements?from_date&to_date` | Movement ledger and totals for a Tehran date range |
| `GET` | `/reports/export/valuation.xlsx` | Excel workbook for the valuation report |
| `GET` | `/reports/export/batches.xlsx?search&status&product_id` | Excel workbook for filtered batches |
| `GET` | `/reports/export/movements.xlsx?from_date&to_date` | Excel workbook for movements in a range |
| `GET` | `/reports/import/products/template.xlsx` | Download the Persian product import template |
| `POST` | `/reports/import/products` | Validate a multipart `file` and import products (`201`) |

Important behavior:

- **Alerts:** only batches with `quantity_on_hand > 0` are considered.
  `expired` contains batches whose expiry is before today in Tehran;
  `near_expiry` contains batches expiring today through 90 days ahead (the same
  batch can only be in one of those lists). `low_stock` contains active
  products whose sellable quantity (sum of non-expired batches) is below their
  reorder point, with `shortage = reorder_point - sellable_quantity`; products
  with no batches count as sellable quantity `0`. Low-stock rows are sorted by
  shortage descending, then name and ID; expiry rows are sorted by expiry date
  ascending, then product name, batch number, and ID. Archived products do not
  produce low-stock alerts, but their existing batches still appear in expiry
  alerts with `product_is_archived: true`. Responses include
  `generated_for_date` (Tehran today) and `near_expiry_days: 90`.
- **Valuation:** `GET /reports/valuation` groups every in-stock batch
  (`quantity_on_hand > 0`, including expired batches and batches of archived
  products) by product. Each row reports `total_quantity`, `sellable_quantity`
  (total minus expired), `expired_quantity`, `near_expiry_quantity` (expiry
  today through 90 days, a subset of sellable), and
  `inventory_value_irr = total_quantity × purchase_price_irr`. Unpriced
  products have `purchase_price_irr: null` and `inventory_value_irr: null`;
  totals sum only priced rows and count `unpriced_products` separately.
  `totals` also carries `product_count`, `total_quantity`, `sellable_quantity`,
  `expired_quantity`, and `near_expiry_quantity`. Rows are ordered by product
  name, then ID.
- **Movement report:** `GET /reports/movements` accepts optional ISO
  `from_date` and `to_date`. `to_date` defaults to today in Tehran;
  `from_date` defaults to `to_date - 29 days`, so an omitted range covers 30
  calendar days including today. Dates are Tehran calendar days and both ends
  are inclusive; the service converts the Tehran midnight bounds to UTC and
  queries `created_at >= start` and `< end`. A start after the end returns
  `422` with `تاریخ شروع گزارش نباید بعد از تاریخ پایان آن باشد.`; a range
  longer than 366 days (difference greater than 365) returns `422` with
  `بازه گزارش حداکثر می‌تواند ۳۶۶ روز باشد.`. Rows are newest first and use
  the same safe movement shape as inventory history. `summary` reports
  `movement_count`, `receipt_quantity`, `count_net_delta`,
  `adjustment_net_delta`, and `net_delta`.
- **Excel exports:** built with `openpyxl` 3.1.5. Every sheet view is
  right-to-left, headers use Tahoma bold white on green, body cells use Tahoma,
  and headers are Persian. Dates are Jalali text (for example
  `۵ دی ۱۴۰۵`); movement timestamps include Jalali date and Tehran time.
  Numeric cells use `#,##0`; prices are converted from stored IRR to whole
  toman in the workbook. Valuation exports contain a main sheet and a
  `خلاصه` summary sheet; movement exports contain the ledger and `خلاصه`;
  batch exports contain one sheet with the same `search`/`status`/`product_id`
  filters and order as `GET /inventory/batches` (`status` defaults to
  `in_stock`). Every user-entered string is forced to a plain string cell, so
  values beginning with `=` cannot become spreadsheet formulas. Filenames are
  fixed ASCII names:
  `pharmamind-valuation-{today}.xlsx`,
  `pharmamind-batches-{today}.xlsx`,
  `pharmamind-movements-{from}_to_{to}.xlsx`, and
  `pharmamind-products-template.xlsx`. Downloads use the `.xlsx` media type
  and an attachment `Content-Disposition`.
- **Import template:** `pharmamind-products-template.xlsx` has a `محصولات`
  sheet with these 11 headers, in this order: `نام محصول`, `نام ژنریک`,
  `بارکد`, `دسته‌بندی`, `شرکت سازنده`, `بسته‌بندی`, `واحد`, `مکان قفسه`,
  `قیمت خرید (تومان)`, `قیمت فروش (تومان)`, `نقطه سفارش`. A second `راهنما`
  sheet explains the fields. Only `نام محصول` is required; blank unit becomes
  `عدد`, blank reorder point becomes `0`, and blank optional text/prices become
  `null`.
- **Import file checks:** the uploaded multipart field is `file`. The filename
  must end in `.xlsx` (case-insensitive, surrounding whitespace ignored); other
  extensions return `422`. An empty file returns `422`; files over 2 MiB
  (2,097,152 bytes) return `413` with
  `حجم فایل اکسل حداکثر ۲ مگابایت است.`. Before parsing XML, the upload must
  be a readable ZIP archive with at most 500 entries and at most 20 MiB
  (20,971,520 bytes) total uncompressed size; otherwise it is rejected as an
  invalid workbook (`422`). Workbooks are opened read-only with
  `data_only=True`; corrupt or unreadable files return `422`.
- **Sheet and header rules:** the reader uses the sheet named `محصولات`, or the
  first sheet if that name is absent. The first non-empty row is the header.
  Headers are trimmed, internal whitespace is collapsed, Arabic/Persian
  `ي`/`ك` are normalized to `ی`/`ک`, and ZWNJ is treated as a space. All 11
  columns must be present exactly once, in any column order; missing, extra,
  or duplicate columns return `422`
  `سرستون‌های فایل با قالب ورود محصولات مطابقت ندارند. لطفاً قالب استاندارد را دانلود و استفاده کنید.`.
  Completely blank rows are skipped. A workbook with only a header row returns
  `422`; more than 500 non-blank product rows returns `422`
  `حداکثر ۵۰۰ محصول در هر فایل قابل ورود است.`. Extra trailing blank header
  cells are ignored.
- **Import row validation:** required `name` is 2–200 characters after
  trimming; optional text limits are `generic_name` 200, `category` 100,
  `company` 150, `packaging` 100, `unit` 30 (default `عدد`), and
  `shelf_location` 100. `barcode` is normalized to 4–64 digits from
  Persian/Latin digits after removing spaces and dashes. Prices are optional
  whole-number toman amounts from `0` to `100,000,000,000,000` (converted ×10
  to IRR; stored maximum `10^15`); decimals, negatives, non-numeric values, and
  booleans are rejected. `reorder_point` is an integer from `0` to `1,000,000`
  (default `0`). Duplicate barcodes within the same file are reported on the
  later row, and barcodes already used in the pharmacy (including by archived
  products) are rejected. Every error is prefixed with the Persian row number
  (`ردیف …:`), at most 20 error messages are returned, and a final line notes
  that more errors may exist when the list was truncated.
- **All-or-nothing import:** validation runs on every row before any product is
  added. If any row fails, nothing is written. Valid rows are inserted in one
  transaction as active products in the session's pharmacy; a database
  `IntegrityError` (for example, a concurrent import using the same barcode)
  rolls the whole import back and returns `409` with
  `این بارکد قبلاً در این داروخانه ثبت شده است.`. Success returns
  `201 {"imported_count": <number>}`.
- **Isolation and safety:** alerts, valuation, movements, exports, and imports
  are filtered by the session's `pharmacy_id`. Report outputs never include
  `pharmacy_id` or internal user IDs; imports accept no `pharmacy_id` or
  `is_archived` input. All `/api/v1` responses, including file downloads and
  uploads, carry `Cache-Control: no-store`. M5 adds no database tables or
  migration.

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

**M5 verification results:**

- Backend tests: **74 passed** (29 M1 tests + 9 M2 staff tests + 9 M3 product
  tests + 9 M4 inventory tests + 18 M5 alert/report/export/import tests)
- Alembic: M5 adds no migration; both databases remain at head
  `6551c1b995d7`, `alembic check` reports no pending operations, and a
  downgrade → upgrade round-trip on the isolated test database succeeded
- Frontend lint: **clean**
- Frontend production build: **succeeded**
- Browser flow verified end to end against an isolated test database:
  - Signed-out `/reports` redirects to `/login`; alert, report, export, and
    template endpoints return `401` without a session
  - Owner registration shows dashboard version `0.6.0`, the M5 roadmap step as
    done, M6 as next, and live `گزارش‌ها` links in the sidebar and dashboard
  - Empty `/reports` alerts show zero metrics and real empty states
  - After receiving stock, counts, adjustments, and expiring two batches:
    alerts show the one low-stock product and its shortage, two expired
    batches, and two near-expiry batches with Jalali expiry dates and day
    counts; valuation cards, rows, and totals match real quantities and toman
    values, including unpriced products
  - Movement report defaults to the last 30 Tehran days, displays summary
    totals and newest-first rows, rejects a start-after-end range and a range
    over 366 days on the client while keeping the previous report, resets to
    30 days, and applies a single-day range
  - Valuation, filtered batches (search plus `expired` status), movements, and
    product template downloads all completed with the expected fixed
    filenames; inspecting the workbooks confirmed RTL sheets, Persian headers,
    Jalali dates, toman prices, numeric cells, summary/guide sheets, and only
    the pharmacy's own data
  - Import rejected no file, a `.csv` extension, a workbook with invalid rows
    (Persian row-numbered errors, nothing created), wrong template headers, and
    a duplicate existing barcode; a valid two-row workbook imported both
    products with Persian/Latin digit normalization and toman ×10 prices, reset
    the form, and refreshed alerts (the imported low-stock product appeared)
  - Manager saw and used all four tabs, including valuation, movements, and
    Excel controls. Employee saw only the alerts tab, the access note, and real
    alert data; direct report/export/template API calls returned `403` with the
    Persian access message
  - A second pharmacy saw only its own product in alerts, valuation, movements,
    and exported workbook bytes; no first-pharmacy product or batch names
    leaked
- Role and security checks: automated tests verify owner/manager access to all
  report endpoints, employee access to alerts only, `403` for employees and
  other pharmacy roles on reports/exports/imports, `401` when signed out,
  cross-origin state-change rejection, and two-pharmacy isolation across
  alerts, reports, workbook contents, and imports
- Layout audited at desktop 1440 px and mobile 390 px / 320 px across all four
  tabs and the owner, manager, and employee roles: RTL direction, no
  horizontal page overflow, no form controls overflowing the viewport, and no
  JavaScript exceptions
- Import hardening checks in tests and browser flow verify wrong extension,
  empty, oversized, corrupt, non-workbook, template-mismatched, over-500-row,
  duplicate-in-file, duplicate-in-pharmacy, archive-entry-limit, and
  uncompressed-size-limit rejection, formula-safe string cells, field
  boundaries, and the 20-error truncation notice

The M1 authentication, M2 staff, M3 product, and M4 inventory tests remain in
the same 74-test suite. The browser verification used the isolated test
database, which was cleaned afterwards; the development database remains empty
at the current migration.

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

M2 and M5 did not change the schema. M4's migration has been applied, and both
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
- **M5 — Alerts, reports, and Excel export/import (done):** low-stock, expired,
  and near-expiry alerts; valuation and movement reports; RTL Persian Excel
  workbooks; product import template and validated all-or-nothing product
  import; role-aware `/reports` page.
- **M6 — AI analytics and marketplace (next):** AI-powered inventory analysis,
  supplier management, the B2B marketplace, customer loyalty, and authorized
  external integrations.
- **Hardening and release:** security review, broader tests, deployment
  documentation, and pagination/performance work for larger data sets.

These future phases are intentionally outside the current MVP.
