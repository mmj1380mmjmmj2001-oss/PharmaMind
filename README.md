# PharmaMind AI

AI-powered pharmacy management and pharmaceutical intelligence platform, designed
for pharmacies in Iran and built to support future international expansion.

The current milestone is **M7 — Hardening and release** (version `0.8.0`), the
stable MVP release:

- PostgreSQL-backed fixed-window rate limiting shared by all API workers:
  login requests per IP (`60` per 15 minutes), failed logins per normalized
  mobile number (`10` per 15 minutes, cleared by a successful login),
  registration per IP (`10` per hour), and integration feeds per IP and per
  API key (`120` per minute each). Exceeded limits return Persian `429`
  responses with `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`,
  and `X-RateLimit-Reset`. Identifiers are hashed before storage, expired
  buckets are cleaned up, and every limit can be tuned or disabled through
  environment variables (for example `RATE_LIMIT_LOGIN_PER_IP`)
- Frontend static hosting: set `FRONTEND_DIST_DIR` to the built
  `frontend/dist` folder and FastAPI serves `index.html`, `/assets`, and SPA
  deep-link fallbacks on the same origin as `/api/v1` (unknown `/api/...` paths
  stay JSON `404`s). This lets one process host the whole application; leaving
  it empty keeps the Vite development setup unchanged
- Request hardening: `Content-Length` bodies above `MAX_REQUEST_BODY_BYTES`
  (default 4 MB) are rejected with `413`, responses include
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and
  production adds `Strict-Transport-Security` and requires every
  `ALLOWED_ORIGINS` entry to use `https://` (the API refuses to start with an
  insecure production origin list)
- Production deployment guide in [`docs/deployment.md`](docs/deployment.md):
  environment variables, PostgreSQL preparation and backups, migrations,
  multi-worker Uvicorn, HTTPS reverse proxy with same-origin static frontend
  serving, health checks, smoke checks, release checklist, and rollback
- Migration `0f7ac40346d1` adds the `rate_limit_buckets` table; both local
  databases are at head and `alembic check` reports no pending changes
- Automated backend tests now total **94 passing tests**, including 10 M7
  hardening tests for login/registration/feed limits, window reset, hashed
  buckets, disabled-mode diagnostics, request size caps, security headers,
  production HSTS, and production origin validation, plus 2 tests for optional
  same-origin frontend static serving and SPA fallback
- The dashboard roadmap marks all eight steps done, and the UI shows version
  `0.8.0` as the stable release

M7 completes the MVP built across **M6** (deterministic inventory analysis,
supplier directory, customer loyalty ledger, B2B marketplace, and revocable
read-only integration keys), **M5** (alerts, reports, Excel export/import),
**M4** (inventory batches, expiry tracking, receiving, counts, adjustments,
and append-only movement history), **M3** (product catalog), **M2** (staff
accounts, roles, and cross-pharmacy isolation), **M1** (pharmacy registration,
Argon2id passwords, server-side `HttpOnly` cookie sessions, protected
login/logout), and the **M0 foundation** (FastAPI, PostgreSQL, SQLAlchemy,
Alembic, React + TypeScript + Vite, Tailwind CSS, Vazirmatn).

No real patient data is used, and there is no fake sample data in the interface.
All analysis numbers come from the signed-in pharmacy's real records.

For a beginner-friendly explanation of the design, read
[`docs/architecture.md`](docs/architecture.md). For production setup, read
[`docs/deployment.md`](docs/deployment.md).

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
│   │   │   ├── suppliers.py        Pharmacy supplier directory endpoints
│   │   │   ├── customers.py        Loyalty customers and points ledger endpoints
│   │   │   ├── intelligence.py     Deterministic inventory analysis endpoint
│   │   │   ├── marketplace.py      B2B listings and purchase inquiry endpoints
│   │   │   ├── integrations.py     Owner API keys and read-only Bearer feeds
│   │   │   ├── deps.py             Session auth, role checks, and IntegrationAuth
│   │   │   └── health.py           Health and database readiness
│   │   ├── core/
│   │   │   ├── config.py           Settings from environment and .env, production checks
│   │   │   ├── database.py         SQLAlchemy engine and session factory
│   │   │   ├── growth.py           M6 limits: loyalty points, marketplace, analysis, keys
│   │   │   ├── inventory.py        Stock quantity limit and near-expiry window
│   │   │   ├── jalali.py           Pure-Python Jalali date formatting helpers
│   │   │   ├── phone.py            Iranian mobile normalization
│   │   │   ├── rate_limit.py       M7 PostgreSQL-backed fixed-window rate limiting
│   │   │   ├── reports.py          Report/import limits and template columns
│   │   │   ├── security.py         Argon2id and session-token helpers
│   │   │   └── text.py             Digit and barcode normalization
│   │   ├── models/                 SQLAlchemy tables
│   │   │   ├── pharmacy.py
│   │   │   ├── user.py
│   │   │   ├── user_session.py
│   │   │   ├── product.py
│   │   │   ├── inventory.py        InventoryBatch and StockMovement tables
│   │   │   ├── supplier.py         Supplier table
│   │   │   ├── customer.py         Customer and LoyaltyTransaction tables
│   │   │   ├── marketplace.py      MarketplaceListing and MarketplaceInquiry tables
│   │   │   ├── integration.py      IntegrationApiKey table
│   │   │   └── rate_limit.py       RateLimitBucket table
│   │   ├── schemas/
│   │   │   ├── auth.py             Auth request/response shapes
│   │   │   ├── staff.py            Staff create/update request shapes
│   │   │   ├── products.py         Product create/update/output shapes
│   │   │   ├── inventory.py        Inventory request/response shapes
│   │   │   ├── reports.py          Alert, report, and import result shapes
│   │   │   ├── suppliers.py        Supplier request/response shapes
│   │   │   ├── customers.py        Customer and loyalty ledger shapes
│   │   │   ├── intelligence.py     Deterministic analysis response shapes
│   │   │   ├── marketplace.py      Listing and inquiry request/response shapes
│   │   │   └── integrations.py     API key create/list shapes
│   │   ├── services/
│   │   │   ├── auth_service.py     Authentication business rules
│   │   │   ├── staff_service.py    Staff rules and tenant isolation
│   │   │   ├── product_service.py  Catalog rules, search, and tenant isolation
│   │   │   ├── inventory_service.py  Inventory rules, expiry status, summary math
│   │   │   ├── report_service.py   Alerts, valuation, movements, validated import
│   │   │   ├── excel_service.py    RTL Persian Excel workbooks and template
│   │   │   ├── supplier_service.py  Supplier CRUD, search, archive, isolation
│   │   │   ├── customer_service.py  Loyalty customers and append-only points ledger
│   │   │   ├── intelligence_service.py  Deterministic inventory analysis
│   │   │   ├── marketplace_service.py  Listings, inquiries, and visibility rules
│   │   │   └── integration_service.py  Hashed API keys and Bearer authentication
│   │   └── main.py                 App entry point, body cap, security headers, 429 handler
│   ├── alembic/
│   │   └── versions/
│   │       ├── de3aba9328f2_create_pharmacies_users_and_sessions.py
│   │       ├── 2788b5811f34_create_products.py
│   │       ├── 6551c1b995d7_create_inventory_batches_and_stock_.py
│   │       ├── f61989758ae9_add_m6_suppliers_customers_loyalty_.py
│   │       └── 0f7ac40346d1_add_rate_limit_buckets.py
│   ├── tests/
│   │   ├── conftest.py             Test database safeguards and fixtures
│   │   ├── test_auth.py            Registration, login, sessions, CSRF
│   │   ├── test_staff.py           Staff roles, permissions, isolation
│   │   ├── test_products.py        Catalog CRUD, search, isolation, roles
│   │   ├── test_inventory.py       Batches, expiry, counts, adjustments, summary, roles, isolation
│   │   ├── test_reports.py         Alerts, reports, Excel exports, import validation, roles, isolation
│   │   ├── test_m6.py              Suppliers, loyalty, analysis, marketplace, integrations, isolation
│   │   ├── test_hardening.py       Rate limits, request caps, headers, production config
│   │   ├── test_static_frontend.py Same-origin frontend serving and SPA fallback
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
│       ├── components/             Workspace shell, state blocks, reusable form pieces
│       ├── lib/
│       │   ├── api.ts              Typed API client, uploads, downloads, M6 clients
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
│       │   ├── ReportsPage.tsx     Alerts, reports, Excel exports, template, product import
│       │   ├── IntelligencePage.tsx  Analysis, suppliers, loyalty customers, integrations
│       │   └── MarketplacePage.tsx   B2B browse, own listings, purchase inquiries
│       ├── App.tsx                 Routes
│       ├── main.tsx                Providers and entry point
│       └── index.css               Tailwind CSS and RTL base styles
├── docs/
│   ├── architecture.md             Architecture and design decisions
│   └── deployment.md               Production deployment and release checklist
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

Key packages added in M1 (reused by M2–M7):

- Backend: `argon2-cffi` 25.1.0
- Frontend: `react-router-dom` 7.18.8

M2, M3, M6, and M7 add no new packages. M4 adds `tzdata` 2026.6 to the backend so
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

### Updating an existing earlier checkout to M7

The current machine has already done this. On another computer that previously
had M0, M1, M2, M3, M4, M5, or M6, run from the project root:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
cd ..\frontend
npm install
```

M7 adds no new packages, so installing `requirements.txt` mainly keeps the M5
report/import dependencies available. M7 adds the schema migration
`0f7ac40346d1`, which creates the `rate_limit_buckets` table; `alembic upgrade
head` applies it and replaces the previous M6 head `f61989758ae9`.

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

### Try the M6 analytics, loyalty, marketplace, and integration features

1. Open **«تحلیل هوشمند»** (`/intelligence`). Owners and managers start on
   **«تحلیل هوشمند موجودی»**: choose a window from 7 to 180 days (default 30)
   and review the real summary cards, reorder recommendations, expiry risks,
   dead stock, data-quality gaps, rule-based Persian insights, and the
   non-medical disclaimer. An empty pharmacy shows zeros and real empty states;
   nothing is fabricated.
2. Open **«تأمین‌کنندگان»** to add a supplier with a name and optional contact,
   phone, email, address, and notes. Owners and managers can search, filter by
   active/archived, edit, archive, and restore. Employees can view the list and
   see a read-only note instead of add/edit/archive controls.
3. Open **«باشگاه مشتریان»** to register a customer with a full name and Iranian
   mobile number. Select a customer to record **«افزودن امتیاز»**,
   **«استفاده از امتیاز»**, or **«اصلاح امتیاز»** with a mandatory note; the
   point balance and newest-first history update together. Archived customers
   cannot receive points changes until restored.
4. Only the owner sees **«اتصال‌های بیرونی»**: create a named integration key,
   copy the `pmk_…` secret shown once, and use it as `Authorization: Bearer`
   against the read-only alert and analysis feeds. The list shows only the key
   prefix and metadata, not the secret again; revoking a key blocks it
   immediately. At most 10 active keys are allowed per pharmacy.
5. Open **«بازارگاه»** (`/marketplace`) to browse active surplus listings from
   other pharmacies. Every price is visibly labelled as seller-reported and
   unverified, with its recording time. Owners and managers also see
   **«آگهی‌های من»** to publish, edit, close, and reopen their own listings;
   editing only the title or description preserves the previous price time,
   while editing the price updates it.
6. For another pharmacy's listing, owners and managers can send a purchase
   inquiry with quantity and message. The seller accepts or declines from
   **«درخواست‌های خرید»** → **«دریافت‌شده»**, and the buyer can withdraw from
   **«ارسالی»**. This is coordination only: no payment, escrow, delivery, or
   automatic stock or loyalty change happens.
7. A manager sees 3 `/intelligence` tabs (analysis, suppliers, customers) and 3
   `/marketplace` tabs; employees see 2 `/intelligence` tabs (suppliers
   read-only, customers manageable) and `/marketplace` browse only without the
   tab strip or action buttons. Direct integration, listing-management, or
   inquiry calls outside a role's permission return `403`; signed-out calls
   return `401`.
8. Each pharmacy only sees and changes its own suppliers, customers, loyalty
   ledger, listings, inquiries, keys, and analysis facts. Another pharmacy's
   record IDs return `404` where an owned record is addressed directly.

### Try the M7 hardening and release checks

1. Repeatedly entering a wrong password for the same mobile number eventually
   shows the Persian rate-limit message instead of another password error. The
   API returns HTTP `429` with `Retry-After`; successful login before the limit
   resets the failure counter. Defaults are 10 failed logins per mobile and 60
   login requests per IP in 15 minutes, and 10 registrations per IP per hour.
2. Integration feeds are limited to 120 requests per minute per IP and per key.
   The limit is shared across all API workers because counters are stored in
   PostgreSQL, not in process memory.
3. A request body larger than `MAX_REQUEST_BODY_BYTES` (default 4 MB) returns
   `413` with a Persian message. In production, `APP_ENV=production` activates
   `Secure` cookies, HSTS, and the rule that every `ALLOWED_ORIGINS` entry must
   be `https://`; an insecure production configuration stops the API at startup.
4. The dashboard shows version `0.8.0`, all roadmap steps marked **«انجام شد»**,
   and the sidebar states that the stable release is ready to deploy. Follow
   [`docs/deployment.md`](docs/deployment.md) for the production checklist.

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
- Login, registration, and integration feeds are rate limited; see
  [Hardening and rate-limit behavior (M7)](#hardening-and-rate-limit-behavior-m7).
  Login requests are limited per IP, failed logins per normalized mobile
  number, and registration per IP. A successful login clears that mobile's
  failed-login counter.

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

## AI analytics, suppliers, loyalty, marketplace, and integrations API (M6)

All M6 endpoints are under `/api/v1`. Pharmacy endpoints derive `pharmacy_id`
from the signed-in session; integration feeds derive it from the API key's
pharmacy. Safe responses never include `pharmacy_id`, key hashes, or internal
actor IDs, use UTC timestamps, and carry `Cache-Control: no-store`.
State-changing session requests keep the same origin check as earlier modules.
Missing or invalid sessions return `401`; role failures return `403` with
`شما به این بخش دسترسی ندارید.`.

### Suppliers

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/suppliers?search&status=active\|archived\|all` | `InventoryAuth` (all staff) | List, search, or filter suppliers |
| `POST` | `/suppliers` | `ProductEditorAuth` (owner/manager) | Add a supplier (`201`) |
| `PATCH` | `/suppliers/{supplier_id}` | `ProductEditorAuth` | Partially edit, archive, or restore |

- `name` is required (2–150 characters after trimming). Optional fields are
  `contact_name` (100), `phone` (30 input; 7–15 digits with optional leading
  `+`, spaces/dashes/parentheses removed and Persian/Latin digits normalized),
  `email` (254, standard address shape), `address` (300), and `notes` (500).
  Blank optional text becomes `null`.
- New suppliers start active in the session's pharmacy. Supplier names are
  unique per pharmacy across active and archived rows; a duplicate returns `409`
  `این نام تأمین‌کننده قبلاً در این داروخانه ثبت شده است.` (and a database
  `IntegrityError` race returns the same `409`).
- `GET /suppliers` defaults to `status=active`; `search` (up to 100 characters)
  performs escaped, case-insensitive matching across name, contact, phone,
  email, address, and notes with Persian/Latin digit variants. Results are
  sorted by name, then ID. There is no pagination yet.
- `PATCH` is partial and requires at least one recognized field. Optional text
  may be cleared with `null` or blank; `name` and `is_archived` reject `null`;
  archive/restore uses `is_archived: true|false`. An empty or unknown-only body
  returns `422`. Unknown or cross-pharmacy IDs return `404`
  `تأمین‌کننده مورد نظر پیدا نشد.`. There is no delete route.

### Loyalty customers and points ledger

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/customers?search&status=active\|archived\|all` | `InventoryAuth` (all staff) | List, search, or filter customers |
| `POST` | `/customers` | `InventoryAuth` | Enroll a customer with `0` points (`201`) |
| `PATCH` | `/customers/{customer_id}` | `InventoryAuth` | Partially edit, archive, or restore |
| `GET` | `/customers/{customer_id}/transactions?limit=1..200` | `InventoryAuth` | Newest-first points ledger (default 50) |
| `POST` | `/customers/{customer_id}/transactions` | `InventoryAuth` | Append an earn/redeem/adjustment (`201`) |

- `full_name` is required (2–150 characters) and `mobile_number` uses the same
  Iranian mobile normalization as login, stored canonically as `09xxxxxxxxx`.
  `notes` is optional (500). Mobiles are unique per pharmacy across active and
  archived customers; duplicates return `409`
  `این شماره موبایل قبلاً برای مشتری دیگری در این داروخانه ثبت شده است.`.
- `GET /customers` defaults to active, supports the same bounded escaped search
  over name, mobile, and notes (up to 100 characters), and sorts by full name
  then ID. New customers start active with `loyalty_points: 0`. `PATCH` is
  partial; `full_name`, `mobile_number`, and `is_archived` reject `null`;
  `notes` can be cleared; empty/unknown-only bodies return `422`. Unknown or
  cross-pharmacy IDs return `404` `مشتری مورد نظر پیدا نشد.`. There is no
  delete route.
- Points transactions are append-only (no edit or delete routes). The body has
  `transaction_type` (`earn`, `redeem`, or `adjustment`), `points_delta`, and a
  mandatory `note` (2–300 characters after trimming). `earn` requires a
  positive delta, `redeem` a negative delta, and `adjustment` a non-zero delta;
  each delta must be within ±10,000,000. The resulting balance must stay between
  `0` and `10,000,000`; otherwise the API returns `409`
  `امتیاز مشتری برای این مقدار کاهش کافی نیست.` or
  `سقف امتیاز باشگاه مشتریان ۱۰٬۰۰۰٬۰۰۰ امتیاز است.`.
- Each points change locks the customer row, writes one `loyalty_transactions`
  row (pharmacy, customer, actor, type, signed delta, `points_after`, note, UTC
  time), and updates the customer balance in the same transaction. Responses
  include the updated customer and ledger entry; ledger entries expose the
  actor's name and role, never internal IDs. Archived customers reject new
  points changes with `409` `امکان ثبت امتیاز برای مشتری بایگانی‌شده وجود ندارد.`.
  There is no link to prescriptions, sales, or patient records.

### Deterministic inventory analysis

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/intelligence/inventory-analysis?window_days=7..180` | `ReportAuth` (owner/manager) | Guardrailed inventory analysis |
| `GET` | `/integrations/feed/inventory-analysis?window_days=7..180` | `IntegrationAuth` (Bearer key) | Same analysis for the key's pharmacy |

`window_days` is an integer from `7` to `180` (default `30`); values outside
that range or non-integers return `422`. Employees and other non-analysis roles
receive `403` on the session endpoint, and signed-out callers receive `401`.

The response is deterministic and computed only from the pharmacy's own rows:

- `generated_for_date` (Tehran today), `window_days`, `near_expiry_days` (`90`),
  and `analysis_mode: "deterministic"`.
- `summary`: active/archived products, in-stock batches, low-stock products,
  expired and near-expiry batches, inventory value in IRR (including expired
  in-stock batches, priced rows only), expired and near-expiry values,
  unpriced products, and dead-stock product count/value.
- `reorder_recommendations`: active products whose sellable quantity (non-expired
  stock) is below `reorder_point`. Each row carries `sellable_quantity`,
  `reorder_point`, `shortage = reorder_point - sellable_quantity`,
  `recent_reduction_quantity` (sum of negative stock movements in the Tehran
  window — recorded count/adjustment reductions, not sales), and
  `recommended_order_quantity = min(1,000,000, max(shortage, recent_reduction))`.
  Rows sort by largest shortage, then name and ID.
- `expiry_risks`: in-stock batches already expired (before Tehran today) or
  expiring today through 90 days ahead, with Jalali-friendly ISO dates, day
  counts, quantity, and stock value when a purchase price exists.
- `dead_stock`: active products with sellable stock but no recorded stock
  reduction in the selected window (priced values sorted highest first; unpriced
  rows after priced rows).
- `data_quality`: counts of active products missing purchase price, selling
  price, or barcode.
- `insights`: 4–5 deterministic Persian sentences summarizing these facts, and
  `disclaimer`: a clear non-medical notice. No external LLM or network service is
  called, and no stock, price, or medicine facts are invented. The analysis is
  not patient diagnosis, prescribing, or treatment advice.

### B2B marketplace

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/marketplace/listings?search` | `InventoryAuth` (all staff) | Browse active listings from all pharmacies |
| `GET` | `/marketplace/listings/mine?status=all\|active\|closed` | `ReportAuth` (owner/manager) | Own listings |
| `POST` | `/marketplace/listings` | `ReportAuth` | Publish a surplus listing (`201`) |
| `PATCH` | `/marketplace/listings/{listing_id}` | `ReportAuth` | Edit, close, or reopen an own listing |
| `GET` | `/marketplace/inquiries?scope=received\|sent` | `ReportAuth` | Received or sent inquiries |
| `POST` | `/marketplace/listings/{listing_id}/inquiries` | `ReportAuth` | Send a purchase inquiry (`201`) |
| `PATCH` | `/marketplace/inquiries/{inquiry_id}` | `ReportAuth` | Accept, decline, or withdraw a pending inquiry |

**Listings**

- Create fields: `title` (2–200), optional `generic_name` (200), `category`
  (100), `description` (500), `quantity` (`1..1,000,000`), `unit` (1–30,
  default `عدد`), `unit_price_irr` (`0..10^15`; the UI enters toman and converts
  ×10), and optional ISO `expiry_date` not before today in Tehran (otherwise
  `422` `تاریخ انقضای آگهی نمی‌تواند پیش از امروز باشد.`). New listings start
  `active` and are attributed to the session's pharmacy and creator.
- Public listing output exposes the seller's pharmacy name, `is_own`,
  `price_source: "seller_reported"`, `price_recorded_at`, status, quantity,
  price, expiry, and timestamps. It never exposes `pharmacy_id`, internal actor
  IDs, or seller user identities. Prices are explicitly unverified
  seller-reported data, not verified market prices.
- `GET /marketplace/listings` returns only active listings from every pharmacy,
  newest first (`created_at desc, id desc`). Optional `search` (up to 100
  characters) does escaped case-insensitive matching over title, generic name,
  category, description, and seller pharmacy name, accepting Persian/Latin
  digits. Pagination is not implemented yet (deferred after M7; exports and lists
are intended for small-to-medium data sets).
- `GET /marketplace/listings/mine` and management always filter by the session's
  pharmacy. `PATCH` requires at least one recognized field; `title`, `quantity`,
  `unit`, `unit_price_irr`, and `status` reject `null`; optional text can be
  cleared; empty/unknown-only bodies return `422`; `status` is `active` or
  `closed`; past `expiry_date` returns `422`. Unknown or other-pharmacy listing
  IDs return `404` `آگهی مورد نظر پیدا نشد.`. There is no delete route.
- `price_recorded_at` starts at creation time and is refreshed only when
  `unit_price_irr` is explicitly present in the `PATCH` payload. Title,
  description, quantity, expiry, or status-only edits preserve the previous
  price timestamp. (The web interface sends only changed fields, so a title-only
  save does not touch the price timestamp.)

**Inquiries**

- `POST /marketplace/listings/{listing_id}/inquiries` takes `quantity`
  (`1..1,000,000`) and `message` (5–500 characters after trimming). The listing
  must exist and be active, belong to another pharmacy, and have enough stated
  quantity; a pharmacy can have only one pending inquiry per listing. Errors:
  own listing `409` `امکان ثبت درخواست برای آگهی داروخانه خودتان وجود ندارد.`;
  closed listing `409` `این آگهی بسته شده است.`; quantity above the listing
  `422` `تعداد درخواستی بیشتر از مقدار اعلام‌شده در آگهی است.`; duplicate pending
  `409` `شما یک درخواست در انتظار بررسی برای این آگهی دارید.`; missing listing
  `404` `آگهی مورد نظر پیدا نشد.`.
- Statuses are `pending`, `accepted`, `declined`, and `withdrawn`. A seller
  (pharmacy owning the listing) may accept or decline a pending inquiry, but
  accepting while the listing is closed returns `409` `این آگهی بسته شده است.`.
  A buyer may withdraw its own pending inquiry. Other role/status combinations
  return `409` `تغییر وضعیت درخواست برای این نقش مجاز نیست.`; changing an
  already resolved inquiry returns `409` `این درخواست قبلاً بررسی یا بسته شده
  است.`; an unknown inquiry or one not involving the caller's pharmacy returns
  `404` `درخواست مورد نظر پیدا نشد.`.
- `GET /marketplace/inquiries?scope=received` (default) lists inquiries for the
  session pharmacy's listings; `scope=sent` lists inquiries it sent. Both are
  newest first and expose the listing, seller/buyer pharmacy names, requester
  name, direction, and safe timestamps.
- Marketplace actions have no payment, escrow, delivery, stock, or loyalty side
  effects. Listings and inquiries are never deleted; stock and payment
  coordination remain outside the platform.

### Owner integration API keys and external feeds

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/integrations/api-keys` | `OwnerAuth` | List all keys (including revoked), newest first |
| `POST` | `/integrations/api-keys` | `OwnerAuth` | Create a key and return its secret **once** (`201`) |
| `POST` | `/integrations/api-keys/{key_id}/revoke` | `OwnerAuth` | Revoke immediately (idempotent) |
| `GET` | `/integrations/feed/alerts` | `IntegrationAuth` | Read-only alerts feed for the key's pharmacy |
| `GET` | `/integrations/feed/inventory-analysis` | `IntegrationAuth` | Read-only deterministic analysis feed |

- Key creation accepts `name` (2–100 characters after trimming) and ignores
  extra fields. The generated token is `pmk_` followed by a 256-bit random
  URL-safe secret. The plaintext `api_key` appears only in the creation
  response; the database stores only its SHA-256 hex digest and a 12-character
  display prefix. Duplicate names are allowed; keys are distinguished by ID.
- Key list/create/revoke metadata includes `id`, `name`, `key_prefix`, scopes
  (`["alerts:read", "analysis:read"]`), `is_active`, creator name, `last_used_at`,
  `revoked_at`, and `created_at`; it never includes the plaintext secret or
  stored hash. Secrets are never logged or included in list responses.
- A pharmacy can have at most **10 active keys**; creating an 11th returns `409`
  `حداکثر ۱۰ کلید فعال برای هر داروخانه مجاز است.`. Revoking sets `revoked_at`
  once and frees a slot; revoking an already-revoked key returns its metadata
  without error. Unknown or cross-pharmacy key IDs return `404`
  `کلید اتصال مورد نظر پیدا نشد.`.
- Feed routes require `Authorization: Bearer <pmk_…>`. A missing header, wrong
  scheme, malformed token, unknown key, or revoked key returns `401`
  `کلید اتصال معتبر نیست یا لغو شده است.` with `WWW-Authenticate: Bearer`.
  Successful use updates `last_used_at`. Feeds return only the key's pharmacy
  data: `/feed/alerts` returns the same shape as `GET /inventory/alerts`, and
  `/feed/inventory-analysis` returns the same deterministic analysis with the
  same `window_days` validation. Keys grant read-only access only; there are no
  write feeds. Key management is owner-only (manager/employee `403`, signed-out
  `401`). M7 adds PostgreSQL-backed rate limits for the feeds (120 requests per
  minute per IP and per key; see below).

## Hardening and rate-limit behavior (M7)

M7 focuses on abuse resistance, safer production defaults, and deployment
readiness. No API shapes changed from M6.

### Rate limits

All counters are fixed-window rows in the `rate_limit_buckets` table, so limits
are shared by every Uvicorn worker and survive process restarts. Bucket keys
contain a SHA-256 prefix of the identifier (IP address, normalized mobile
number, or integration key ID), never the raw value. Expired buckets are
cleaned up opportunistically. Limits and windows are environment variables:

| Scope | Default limit | Window | Bucket / reset behavior |
|---|---|---|---|
| Login requests per client IP | `60` | 15 min (`900` s) | Every login request counts |
| Failed logins per mobile | `10` | 15 min (`900` s) | Unknown, wrong-password, disabled-user, and locked-out requests count; successful login clears the bucket |
| Registrations per client IP | `10` | 60 min (`3600` s) | Validated registration requests count |
| Integration feeds per client IP | `120` | 60 s | Counted before key lookup, so invalid-token guessing is throttled too |
| Integration feeds per API key | `120` | 60 s | Counted after the key is resolved, before `last_used_at` is updated |

When a limit is exceeded the API returns `429` with:

- JSON body `{"detail": "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید."}`
- `Retry-After` (seconds until the current window ends)
- `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, and `X-RateLimit-Reset`
  (Unix timestamp of the window end)

`RATE_LIMIT_ENABLED=false` disables counting for local diagnostics or load
tests only. The settings are `RATE_LIMIT_LOGIN_PER_IP`,
`RATE_LIMIT_LOGIN_WINDOW_SECONDS`, `RATE_LIMIT_FAILED_LOGINS_PER_MOBILE`,
`RATE_LIMIT_REGISTER_PER_IP`, `RATE_LIMIT_REGISTER_WINDOW_SECONDS`,
`RATE_LIMIT_INTEGRATION_PER_IP`, `RATE_LIMIT_INTEGRATION_PER_KEY`, and
`RATE_LIMIT_INTEGRATION_WINDOW_SECONDS`. Behind a reverse proxy, start Uvicorn
with `--proxy-headers` and a trusted `--forwarded-allow-ips` address so
`request.client.host` is the real client IP; the app itself never trusts raw
`X-Forwarded-For` headers.

### Request and response hardening

- If `Content-Length` exceeds `MAX_REQUEST_BODY_BYTES` (default `4000000`), the
  middleware returns `413` with
  `{"detail": "حجم درخواست بیش از حد مجاز است."}` before the route runs. The
  Excel import endpoint keeps its own 2 MiB file-size check.
- Every response includes `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`. All
  `/api/v1` responses keep `Cache-Control: no-store`.
- When `APP_ENV=production`, responses also include
  `Strict-Transport-Security: max-age=31536000`, session cookies are `Secure`,
  and startup fails with a clear error if any `ALLOWED_ORIGINS` entry is not
  `https://`. Same-origin state-changing requests remain allowed automatically,
  so an empty `ALLOWED_ORIGINS` is valid for same-origin deployments.
- No pagination or streaming exports have been added yet; the existing row
  limits and small-to-medium dataset guidance still apply.
- When `FRONTEND_DIST_DIR` points to the built `frontend/dist` folder, FastAPI
  serves the SPA and hashed assets on the same origin as the API; unknown API
  paths still return JSON `404` and `index.html` is served for client-side
  routes such as `/intelligence`. Startup fails fast if the folder has no
  `index.html`.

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

**M7 verification results:**

- Backend tests: **94 passed** (29 M1 tests + 9 M2 staff tests + 9 M3 product
  tests + 9 M4 inventory tests + 18 M5 alert/report/export/import tests + 8 M6
  suppliers, loyalty, analysis, marketplace, and integration tests + 10 M7
  hardening tests for rate limits, window reset, hashed buckets, disabled mode,
  body caps, security headers, HSTS, and production origin validation + 2
  static frontend serving/SPA fallback tests)
- Alembic: M7 migration `0f7ac40346d1` creates `rate_limit_buckets` (`key`
  primary key, `window_started_at`, `expires_at`, `request_count >= 1` check,
  and an `expires_at` index); both the development and isolated test databases
  are at head `0f7ac40346d1`, `alembic check` reports no pending operations on
  either database, and a downgrade to `f61989758ae9` → upgrade back to head
  round-trip on the isolated test database succeeded
- Frontend lint: **clean**
- Frontend production build: **succeeded**
- Browser smoke verified against the isolated test database with headless
  Chromium at 1440 px (backend started with `RATE_LIMIT_FAILED_LOGINS_PER_MOBILE=2`
  for the smoke run):
  - After browser login with a freshly registered account, the dashboard showed
    version `۰.۸.۰`, all 8 roadmap steps marked **«انجام شد»**, no **«گام
    بعدی»** badge anywhere, and the sidebar **«نسخه پایدار»** wording with the
    stable-release message. The page was RTL with no horizontal overflow, and
    the dashboard and rate-limit screenshots were reviewed
  - After logout, two wrong passwords showed the generic invalid-credentials
    message (API `401`), and the third wrong password showed the Persian
    rate-limit message from the API `429` response with `Retry-After: 900` and
    `X-RateLimit-Remaining: 0`. No JavaScript exceptions occurred; only the
    expected network log entries for the intentional `401`/`429` responses
  - `GET /api/v1/health` returned version `0.8.0`, `Permissions-Policy:
    camera=(), microphone=(), geolocation=()`, and `Cache-Control: no-store`,
    with no HSTS header outside production
- The isolated test database was cleaned after verification; both databases are
  empty and at migration head `0f7ac40346d1`.

The earlier M1–M6 tests remain in the same 94-test suite, and the 2 static
frontend tests cover same-origin serving and SPA fallback. The headless-browser
script used for the manual smoke is a temporary testing aid, not part of the
application. The committed automated tests are the pytest suite and frontend
lint/build.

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
- Integration API key secrets are shown once in the owner's response and kept
  only in React memory for that view. The database stores only a SHA-256 hash
  and a short display prefix; keys are never written to logs, summaries, or
  documentation.

## Migrations

Five migrations exist under `backend/alembic/versions/`:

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
- `f61989758ae9_add_m6_suppliers_customers_loyalty_.py` — M6 tables
  `suppliers` (unique pharmacy+name, archive index), `customers` and
  `loyalty_transactions` (pharmacy+mobile uniqueness, points range checks,
  earn/redeem/adjustment sign checks, indexes), `marketplace_listings` and
  `marketplace_inquiries` (quantity/price range checks, status enums, indexes),
  and `integration_api_keys` (unique SHA-256 `key_hash`, pharmacy index)
- `0f7ac40346d1_add_rate_limit_buckets.py` — M7 `rate_limit_buckets` table
  (`key` primary key, `window_started_at`, `expires_at`, `request_count >= 1`
  check, and an `expires_at` index)

M2 and M5 did not change the schema. Both databases are at revision
`0f7ac40346d1` (head).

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
- **M6 — AI analytics and marketplace (done):** deterministic inventory
  analysis with Persian insights and guardrails; supplier directory; customer
  loyalty club with append-only points ledger; pharmacy-to-pharmacy B2B
  marketplace with explicitly unverified seller-reported prices and purchase
  inquiries; owner-managed hashed integration API keys and read-only feeds;
  role-aware `/intelligence` and `/marketplace` pages.
- **M7 — Hardening and release (done):** PostgreSQL-backed fixed-window rate
  limiting for login, registration, and integration feeds with hashed bucket
  keys and standard `429`/`Retry-After` responses; request body size cap;
  `Permissions-Policy`, production HSTS, and HTTPS-only production origin
  validation; 10 new hardening tests; production deployment guide; version
  `0.8.0` stable release.

The MVP roadmap is complete. Future work (pagination and streaming for larger
data sets, password reset/SMS verification/2FA, background jobs, deeper
analytics) is intentionally outside this release and should be planned as a
new phase when needed. See [`docs/deployment.md`](docs/deployment.md) for
production operation and known limitations.
