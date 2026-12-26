# PharmaMind AI — Architecture

This document explains how the system is organized and why, using plain
language. It describes what exists after **M4** (the pharmacy product catalog
plus inventory batches, expiry tracking, receiving, counts, adjustments, and
append-only movement history) and the guardrails later milestones must follow.

## 1. The big picture

```text
┌─────────────────────────────────────────────────────────────┐
│ Browser                                                       │
│ React + TypeScript + Tailwind CSS + React Router              │
│ Persian-first, RTL, Vazirmatn font                            │
│ Keeps the signed-in user in memory only; session is HttpOnly  │
└───────────────────────────┬─────────────────────────────────┘
                            │ JSON over HTTP under /api/v1
                            │ cookies included (credentials: include)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│ Backend API — FastAPI                                         │
│                                                              │
│  api/       receive requests, validate input, set cookies     │
│  services/  business rules, hashing, sessions, tenant rules   │
│  models/    SQLAlchemy table definitions                      │
│  schemas/   Pydantic request/response shapes                  │
│  core/      settings, database engine, phone + security utils │
└───────────────────────────┬─────────────────────────────────┘
                            │ SQL through SQLAlchemy
                            ▼
┌─────────────────────────────────────────────────────────────┐
│ PostgreSQL                                                    │
│  pharmacies ──< users ──< user_sessions                       │
│      ├──< products ──< inventory_batches ──< stock_movements  │
│      └──< stock_movements (pharmacy-scoped ledger)            │
│  pharmamind       development data                            │
│  pharmamind_test  automated tests only                        │
└─────────────────────────────────────────────────────────────┘
```

In development, Vite runs the frontend on port `5173` and proxies `/api` to
FastAPI on port `8000`. The browser therefore sees one origin, so cookies work
without CORS workarounds. In production, the built frontend and the API should
also be served from one HTTPS origin.

## 2. What each part does

| Part | Simple explanation | Rule for contributors |
|---|---|---|
| Frontend | What staff see and click | UI concerns only; client validation is convenience, never security |
| API routes | Reception desk for requests | Keep thin; handle HTTP concerns, not business rules |
| Services | Business rules and decisions | Receive `db` and input; enforce rules and permissions |
| Models | Structure of stored data | No HTTP or UI logic |
| Schemas | Shape and validation of API data | Never return password hashes or session tokens |
| Database | Permanent shared storage | All structure changes go through Alembic migrations |

## 3. Multi-tenancy and roles

A **tenant** is one pharmacy. The platform uses a shared database with strict
separation: every pharmacy-owned table contains a `pharmacy_id` column.

Rules for current and future milestones:

1. `pharmacy_id` comes from the authenticated session, never from a request
   body or query parameter for normal pharmacy users.
2. Every read and write is filtered by the session's `pharmacy_id`.
3. Accessing another pharmacy's record returns `404 Not Found`, so attackers
   cannot discover whether the record exists.
4. Tenant-owned tables use indexed `pharmacy_id` columns and composite database
   constraints where practical.
5. Cross-pharmacy isolation tests using two pharmacies are required as soon as
   staff and pharmacy-owned records exist (M2 onward).

### Current roles

The `users.role` column reserves the full role list:

| Role | Scope | Status after M4 |
|---|---|---|
| `super_admin` | Internal platform operator; `pharmacy_id` must be `NULL` | Enum reserved; secure operator provisioning not built yet |
| `owner` | Full access to their pharmacy | Created automatically by public registration; manages staff, catalog, and inventory |
| `manager` | Day-to-day products, stock, imports, reports | Created by the owner through staff management; can add/edit/archive products and perform inventory operations (future module permissions to be added) |
| `employee` | Search, view stock, permitted stock operations | Created by the owner through staff management; views products read-only and can view inventory, receive stock, count batches, and adjust stock (future module permissions to be added) |
| `company_representative` | Future marketplace role | Reserved for a later phase |
| `distributor` | Future marketplace role | Reserved for a later phase |

A database check constraint enforces that `super_admin` has no pharmacy and
every other role belongs to exactly one pharmacy. Public registration ignores
any client-supplied `role` or `is_active`; it always creates an `owner` with
`is_active = true`.

Permissions are enforced on the backend. Hiding a button is never considered
security. FastAPI dependencies in `app/api/deps.py` provide `CurrentAuth`,
`require_roles(...)`, `OwnerAuth` (M2), `ProductViewerAuth` /
`ProductEditorAuth` (M3), and `InventoryAuth` (M4).

### Staff accounts and owner-only management (implemented in M2)

Only an `owner` can use the staff endpoints. Managers, employees, and other
non-owner roles receive `403`; signed-out callers receive `401`.

- **Listing** (`GET /api/v1/staff`) returns every user whose `pharmacy_id`
  matches the signed-in owner's pharmacy, with the owner listed first.
- **Creating** (`POST /api/v1/staff`) accepts only `manager` or `employee`.
  Other roles are rejected with `422`. Extra request fields such as
  `pharmacy_id` or `is_active` are ignored: the account always belongs to the
  owner's pharmacy, starts active, and never becomes an owner. Mobile numbers
  are globally unique, so a number already used in any pharmacy returns `409`.
- **Updating** (`PATCH /api/v1/staff/{staff_id}`) can change `role`,
  `is_active`, or both, and requires at least one non-null field. The target is
  looked up with both its ID and the owner's `pharmacy_id`. A target in another
  pharmacy or an unknown ID returns `404` rather than revealing that it exists.
  The owner account is protected and cannot be changed through these endpoints
  (`403`).
- **Immediate effect:** every request resolves the user row from the database,
  so a role change applies to existing sessions immediately. Deactivating a
  user also revokes all of that user's open sessions in the same transaction.
  Deactivated users cannot log in; after reactivation they must log in fresh,
  and old revoked cookies remain invalid.
- **No secrets:** staff responses use the same safe `UserOut` schema as `/me`,
  including `created_at` and the pharmacy summary. Passwords are hashed with
  Argon2id and never returned or logged.

### Product catalog (implemented in M3)

Every product belongs to exactly one pharmacy. `GET /api/v1/products` is open
to any signed-in pharmacy user (`owner`, `manager`, `employee`);
`POST /api/v1/products` and `PATCH /api/v1/products/{product_id}` require
`owner` or `manager` (`ProductEditorAuth`). Employees and other pharmacy roles
receive `403` with `شما به این بخش دسترسی ندارید.` on writes; signed-out requests
receive `401`.

- **Fields:** required `name` (2–200 characters) and `unit` (default `عدد`);
  optional `generic_name`, `barcode`, `category`, `company`, `packaging`,
  `shelf_location`, `purchase_price_irr`, and `selling_price_irr`;
  `reorder_point` defaults to `0`; `is_archived` starts `false`. All rows carry
  UTC `created_at` and `updated_at`.
- **Tenant isolation:** `pharmacy_id` is read from the session only. Unknown
  IDs and products owned by another pharmacy return `404` with
  `محصول مورد نظر پیدا نشد.`. Client-supplied fields such as `pharmacy_id` or
  `is_archived` on create are ignored.
- **Barcodes:** optional. `app/core/text.py` converts Persian/Arabic digits and
  removes spaces and dashes, requiring 4–64 digits. The database enforces
  `UNIQUE (pharmacy_id, barcode)`; multiple `NULL` barcodes are allowed.
  Duplicate barcodes within the same pharmacy (including archived products)
  return `409` with `این بارکد قبلاً در این داروخانه ثبت شده است.`.
- **Search and status:** `GET /products` accepts `search` (up to 100
  characters) and `status=active|archived|all` (default `active`). Search is
  case-insensitive `ILIKE` over `name`, `generic_name`, `barcode`, `category`,
  `company`, `packaging`, `unit`, and `shelf_location`, with `%`, `_`, and `\`
  escaped so input is plain text. Persian or Latin digits are both matched
  against stored values. Results are ordered by `name`, then `created_at`, and
  are returned in full (no pagination yet).
- **Partial updates:** `PATCH /products/{product_id}` changes only fields
  explicitly present in the request. `null` (or blank text) clears optional
  fields; `name`, `unit`, `reorder_point`, and `is_archived` cannot be `null`.
  An empty body or unknown-only body returns `422`. Archive and restore are
  `PATCH` requests with `is_archived: true` / `false`.
- **No hard delete:** there is no `DELETE` route (returns `405`). Archiving is
  the only removal action so future inventory batches, movements, and reports
  keep their product references.
- **Limits:** prices are integer IRR from `0` to `10^15`; `reorder_point` is an
  integer from `0` to `1,000,000`. Database check constraints also forbid
  negative prices and reorder points.
- **Output:** the safe `ProductOut` shape never includes `pharmacy_id` and
  serializes timestamps in UTC. All responses use `Cache-Control: no-store`,
  and state-changing routes pass the same origin check as staff and auth.

### Inventory (implemented in M4)

Inventory records belong to one pharmacy and are always filtered by the
session's `pharmacy_id`. Any signed-in pharmacy user (`owner`, `manager`, or
`employee`) can read inventory and perform stock operations (`InventoryAuth`);
other pharmacy roles receive `403` with `شما به این بخش دسترسی ندارید.`, and
signed-out requests receive `401`.

- **Batches:** each row is one pharmacy's stock of a product with a specific
  `batch_number` and `expiry_date` (a `DATE`, not a timestamp), plus
  `quantity_on_hand` between `0` and `1,000,000`. The database enforces
  `UNIQUE (pharmacy_id, product_id, batch_number)`. Receiving the same product,
  batch number, and expiry adds to the existing row; a different expiry returns
  `409`.
- **Receiving:** `POST /api/v1/inventory/receipts` validates an active product
  in the session's pharmacy, a future-or-today expiry in Tehran, a positive
  quantity up to the limit, and an optional note. Archived products cannot
  receive new stock (`409`). Existing rows are updated under a row lock and
  concurrent first-receipt races retry once or return a duplicate conflict.
  Every change and its movement row commit in one transaction.
- **Counts:** `POST /api/v1/inventory/batches/{batch_id}/count` sets the batch
  to the physically counted quantity (`0`–`1,000,000`) and always appends a
  `count` movement, even when the delta is zero.
- **Adjustments:** `POST /api/v1/inventory/batches/{batch_id}/adjustments`
  requires a non-zero signed `quantity_delta` and a mandatory reason (2–500
  characters). Overdrawing below zero or exceeding the maximum returns `409`.
  Counts and adjustments also work on existing batches of archived products so
  old stock can be written off; only new receipts are blocked.
- **Append-only history:** `stock_movements` stores the pharmacy, product,
  batch, acting user, type (`receipt`, `count`, or `adjustment`), signed
  `quantity_delta`, resulting `quantity_after`, optional note, and UTC
  `created_at`. The API offers no edit or delete routes. Database check
  constraints keep deltas and resulting quantities within range, require
  receipt deltas to be positive, and require adjustment deltas to be non-zero.
- **Listing and search:** `GET /api/v1/inventory/batches` filters by expiry
  state (`in_stock`, `expiring_soon` within 90 days in Tehran, `expired`, or
  `all`), optional `product_id`, and escaped `ILIKE` search over product name,
  generic name, barcode, shelf location, and batch number with Persian/Latin
  digit variants. Rows are ordered by expiry date, product name, then batch
  number. `expiry_status` and `days_until_expiry` are computed server-side
  against today's date in `Asia/Tehran`. There is no pagination yet.
- **History:** `GET /api/v1/inventory/movements` returns newest first, with
  optional product, batch, type, and `limit` (1–200, default 50) filters and
  safe actor name/role fields.
- **Summary:** `GET /api/v1/inventory/summary` computes in-stock, near-expiry,
  and expired batch counts, inventory value from product purchase prices (in
  IRR; unpriced in-stock batches are reported separately), and low-stock active
  products whose sellable quantity excludes expired batches. The dashboard and
  inventory page both read this real summary.
- **Isolation and safety:** unknown or cross-pharmacy products and batches
  return `404`; responses omit `pharmacy_id` and internal user IDs, use UTC
  timestamps, and carry `Cache-Control: no-store`.

## 4. Authentication and sessions (implemented in M1)

### Tables

- `pharmacies`: `id` UUID, `name`, optional `license_number`, timestamps.
- `users`: `id` UUID, `pharmacy_id` (nullable only for `super_admin`),
  `full_name`, globally unique `mobile_number`, `password_hash`, `role`,
  `is_active`, `last_login_at`, timestamps.
- `user_sessions`: `id` UUID, `user_id`, unique `token_hash`, `expires_at`,
  optional `revoked_at`, `created_at`.

Foreign keys cascade on delete, though normal application behavior disables or
revokes records instead of deleting users with history.

### Iranian mobile normalization

`app/core/phone.py` converts Persian/Arabic digits, spaces, dashes, `+98`,
`0098`, and `98` prefixes into the canonical `09xxxxxxxxx` format and rejects
anything that is not a valid Iranian mobile number. The same canonical value is
used for storage, uniqueness checks, login, and display.

### Password handling

- Passwords are hashed with **Argon2id** through `argon2-cffi`.
- Parameters are explicit: time cost 3, memory cost 65,536 KiB (64 MiB),
  parallelism 4, 32-byte hash, 16-byte salt.
- Plain-text passwords are never stored, returned, logged, or included in API
  responses.
- Password validation requires at least 8 characters (and at most 128) with at
  least one letter and one digit.
- If Argon2 parameters change later, a successful login transparently re-hashes
  the password using the new parameters.

### Registration flow

`POST /api/v1/auth/register`:

1. Validate input and normalize the mobile number.
2. Reject with `409 Conflict` if the mobile number already exists, including
   when typed in a different format.
3. Hash the password.
4. In one database transaction, insert the pharmacy, its owner user, and a
   session row. A database uniqueness constraint is the final guard against two
   simultaneous registrations with the same mobile number.
5. Set the session cookie and return the safe user/pharmacy representation.

### Login flow

`POST /api/v1/auth/login`:

1. Normalize the mobile number and look up the user.
2. If the user does not exist, verify the supplied password against a dummy
   Argon2id hash so unknown numbers take comparable time.
3. If the password is wrong or the account is inactive, return the same generic
   `401` message: `شماره موبایل یا رمز عبور نادرست است.`
4. On success, optionally re-hash, update `last_login_at`, create a new session
   row, set the cookie, and return the user.

### Session tokens and cookies

- A login creates a random token with `secrets.token_urlsafe(32)`.
- Only the **SHA-256 hex digest** of the token is stored in
  `user_sessions.token_hash`. A database leak does not expose usable session
  cookies.
- The raw token is sent to the browser in the `pm_session` cookie (name
  configurable through `SESSION_COOKIE_NAME`):
  - `HttpOnly` — JavaScript cannot read it.
  - `SameSite=Lax` — not sent on most cross-site requests.
  - `Path=/`.
  - `Secure` when `APP_ENV=production`; absent in local HTTP development.
  - Lifetime `SESSION_TTL_HOURS` (default 168 hours / 7 days).
- The frontend never stores tokens in `localStorage` or `sessionStorage`. On
  page load it calls `GET /api/v1/auth/me` and the browser attaches the cookie
  automatically.
- A session is accepted only when it is not revoked, not expired, and its user
  is active. Otherwise `/auth/me` returns `401`.
- `POST /api/v1/auth/logout` sets `revoked_at` on the server row and asks the
  browser to delete the cookie. Even if someone replays the old cookie, the
  server rejects it. Logout works without an authenticated session and always
  returns `204`.

### CSRF and response hardening

- Because sessions use cookies, state-changing requests (`POST`, `PUT`,
  `PATCH`, `DELETE`) with an `Origin` header are checked against the request's
  own origin and the `ALLOWED_ORIGINS` setting. Same-origin requests are always
  accepted; configured development origins are allowed for the Vite proxy.
  Other origins receive `403`.
- All `/api/v1` responses include `Cache-Control: no-store`, so authenticated
  data and user-specific responses are not cached.
- Responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  and `Referrer-Policy: no-referrer`.
- In production, set `ALLOWED_ORIGINS` to the real HTTPS origin and run behind
  HTTPS. `APP_ENV=production` makes the session cookie `Secure`.

### Planning notes

Login rate limiting / lockout, password reset, mobile ownership verification
(SMS OTP), and two-factor authentication are not part of M1. Rate limiting is
part of production hardening; the other features should be added only when
their requirements are defined. Any future password reset must use
single-use, expiring, hashed tokens and must not reveal whether an account
exists.

## 5. Data conventions

### Money

- All monetary values are stored as whole-number **Iranian rials (IRR)** using
  `BIGINT`, never floating-point numbers.
- Field names carry the unit explicitly, for example `purchase_price_irr` and
  `selling_price_irr`.
- Staff enter and read prices in **toman** in the interface. The frontend
  converts toman to rials (× 10) before sending data and rials to toman for
  display.
- Conversions and Persian number formatting live in helper modules under
  `frontend/src/lib/`, not scattered through components.

### Dates and times

- Timestamps such as `created_at` are stored as timezone-aware UTC values
  (`TIMESTAMPTZ`) and displayed in `Asia/Tehran`.
- An expiry date is a calendar date, not a moment in time, so it is stored as
  `DATE`.
- The API accepts and returns ISO dates. Users see and enter Jalali dates in the
  interface through helper functions in `frontend/src/lib/format.ts`
  (Jalali↔Gregorian conversion, month lengths, leap years, Tehran "today", and
  formatting). The server uses `ZoneInfo("Asia/Tehran")` for expiry comparisons
  and the backend depends on `tzdata` so that zone is available on Windows and
  minimal deployments.
- Input digits may be Persian or English; forms normalize them before sending
  or let the backend normalize them.

### Product and inventory data (products in M3; inventory in M4)

```text
pharmacies ──< users
     │
     ├──< user_sessions
     │
     └──< products ──< inventory_batches ──< stock_movements
```

- `products` (implemented in M3): `id`, `pharmacy_id`, name, optional generic
  name, barcode, category, company, packaging, shelf location, `unit` (default
  `عدد`), optional purchase/selling prices in IRR, `reorder_point`, `is_archived`
  flag, and UTC timestamps. A unique `(pharmacy_id, barcode)` constraint,
  non-negative check constraints, and a `(pharmacy_id, is_archived)` index back
  the catalog queries.
- `inventory_batches` (implemented in M4): `id`, `pharmacy_id`, `product_id`,
  `batch_number`, `expiry_date` (`DATE`), `quantity_on_hand` (0–1,000,000),
  and UTC `created_at`/`updated_at`. Unique
  `(pharmacy_id, product_id, batch_number)`, a quantity range check, and
  pharmacy/product and pharmacy/expiry indexes. Available stock for a batch is
  its `quantity_on_hand`; total product stock is the sum across batches.
- `stock_movements` (implemented in M4): append-only ledger of every quantity
  change with `pharmacy_id`, `product_id`, `batch_id`,
  `performed_by_user_id`, `movement_type` (`receipt`, `count`, `adjustment`),
  `quantity_delta`, `quantity_after`, optional note, and UTC `created_at`.
  Check constraints enforce allowed type/delta combinations and quantity
  bounds; composite indexes support pharmacy-scoped history queries.
- Corrections are recorded as counts or adjustments with an actor and reason,
  never silent edits. "Deleting" a product with history archives it, preserving
  reports, stock batches, and movement records; there is no product, batch, or
  movement delete endpoint.
- Suppliers are not yet full records; the MVP keeps optional notes on stock
  movements until purchasing and supplier modules exist. The dashboard shows
  real catalog and inventory statistics from these tables, with `—` only while
  data is loading or unavailable.

## 6. AI guardrails (future phases)

The AI assistant and forecasting modules are not part of the MVP. When they are
added:

1. Analytics are calculated with deterministic, permission-checked database
   queries first (for example: low-stock items, 60-day expiry list, reorder
   quantity).
2. The language model receives only those structured, authorized facts and
   turns them into a clear Persian answer with the numbers and time range used.
3. The model never receives unrestricted database access and never invents
   medicine facts, prices, or stock levels.
4. Price records always carry their source and update timestamp. Unofficial
   channels are never treated as verified pricing data.
5. The assistant refuses patient diagnosis, prescribing, or treatment advice.

## 7. Frontend structure after M4

- `src/main.tsx` — wraps the app in `BrowserRouter` and `AuthProvider`.
- `src/App.tsx` — routes:
  - `/login` and `/register` are public-only; signed-in users are sent to `/`.
  - `/` is protected; signed-out visitors are sent to `/login`.
  - `/products` is protected by `RequireAuth`; any signed-in pharmacy user may
    open it. The page itself adapts to the role, while the API enforces write
    permissions.
  - `/inventory` is protected by `RequireAuth`; any signed-in pharmacy user may
    open it and perform stock operations, with the backend enforcing roles.
  - `/staff` is nested under both `RequireAuth` and `RequireOwner`; signed-out
    visitors go to `/login`, and non-owners are redirected to `/`.
  - unknown paths redirect to `/`.
- `src/auth/AuthProvider.tsx` — loads `/auth/me` on startup, exposes `login`,
  `register`, `logout`, and holds the current user in memory only.
- `src/auth/RouteGuards.tsx` — `RequireAuth`, `RequireOwner`, and `PublicOnly`
  guards plus a loading screen while the session is checked.
- `src/pages/LoginPage.tsx` — mobile + password form with client validation,
  password visibility toggle, Persian error messages, and generic server error
  display.
- `src/pages/RegisterPage.tsx` — pharmacy, optional license, owner, mobile,
  password, and confirmation fields with accessible inline errors and focus on
  the first invalid field.
- `src/components/WorkspaceShell.tsx` — shared signed-in layout: RTL desktop
  sidebar, top bar, mobile navigation, account summary, server-revoking logout,
  and role-aware navigation. «محصولات» and «موجودی و انبار» are live for every
  signed-in user; staff management appears only for owners; purchasing,
  reports, and settings remain marked as coming soon. Hiding links is
  convenience only; the API enforces permissions.
- `src/pages/DashboardPage.tsx` — protected workspace dashboard:
  - Real account details from the authenticated session
  - Live health/readiness status with retry
  - Real active and archived product counts and real inventory summary values
    (inventory value in toman, low-stock active products, and near-expiry
    batches within 90 days), loaded together with `Promise.allSettled`; each
    card shows `—` only while loading or when its request fails
  - Role-aware catalog and inventory call-to-action buttons plus owner
    staff-management call-to-action
  - Updated milestone roadmap (M4 done, alerts/reports/Excel next)
- `src/pages/StaffPage.tsx` — owner-only staff management:
  - Real summary counts for users, managers, employees, and inactive accounts
  - Form to create a manager or employee with inline validation, confirm
    password, duplicate-mobile feedback, and accessible errors
  - Staff list with Persian role labels, formatted mobile numbers, Jalali
    membership dates, owner protection, role selector, and activate/deactivate
    actions with pending, success, and error states
  - Loading, retry, and empty states
- `src/pages/ProductsPage.tsx` — role-aware product catalog:
  - Owner and manager: inline add/edit form with optional fields, toman price
    entry (converted to IRR by `parseTomanToIrr`), barcode and number
    normalization, inline validation, first-invalid-field focus, and
    server-error display (including duplicate-barcode `409`)
  - Employee: read-only catalog with a clear note that add/edit/archive is
    limited to owners and managers; form and action buttons are not rendered
  - Debounced (300 ms) search with clear button, active/archived/all tabs,
    refresh, loading/error/empty states, and stale-request cancellation
  - Product cards showing prices in toman, unit, reorder point, optional
    catalog fields, canonical barcode, archive/edit badges, and Jalali
    registration/edit dates
  - Archive/restore with per-item pending state, notices, and no hard delete
- `src/pages/InventoryPage.tsx` — inventory workspace for signed-in staff:
  - Live summary cards for in-stock batches, inventory value in toman,
    low-stock products (with unpriced-batch and expired-stock captions), and
    near-expiry batches
  - Receipt form with active-product select, batch number, Jalali expiry
    selectors defaulting to one year ahead (clamping the day to month length),
    quantity, and optional note; client validation plus server `409`/`422`
    messages; resets after success
  - Batch list with 300 ms debounced search (Persian/Latin digits), status tabs
    (`دارای موجودی`, `نزدیک انقضا`, `منقضی`, `همه`), refresh, and cards showing
    Jalali expiry, day countdown, expiry-status and archived badges
  - Per-batch inline count and adjustment panels with live resulting-quantity
    previews, signed quantity parsing, and validation for zero adjustments,
    required reasons, insufficient stock, and the 1,000,000 limit
  - Movement history with type tabs (all, receipt, count, adjustment), newest
    first, showing Jalali timestamps, actor name and role, delta, resulting
    quantity, and note
  - Non-staff roles see a clear no-access message; loading, error, and empty
    states cover every section
- `src/lib/api.ts` — typed fetch client, includes cookies, supports `PATCH`,
  and converts server errors and network failures into Persian `ApiError`
  messages. Includes catalog and inventory clients: `listProducts`,
  `createProduct`, `updateProduct`, `listInventoryBatches`, `receiveStock`,
  `countInventoryBatch`, `adjustInventoryBatch`, `listStockMovements`, and
  `getInventorySummary`.
- `src/lib/app-info.ts` — shared application version displayed in the UI.
- `src/lib/format.ts` — Persian/Latin digit conversion, Iranian mobile
  normalization and display formatting, Jalali↔Gregorian conversion helpers
  and Jalali date formatting, toman↔IRR conversion and formatting, signed
  quantity parsing/formatting, and barcode/reorder-point/quantity input
  parsing.
- `src/lib/labels.ts` — Persian role names.
- `src/components/` — reusable brand mark, auth visual frame, form field,
  password input, form alert, form notice, loading view, and workspace shell.

All layout uses logical CSS properties and RTL-native flex/grid. The Vazirmatn
font is bundled locally through `@fontsource-variable/vazirmatn`; the app does
not depend on an external font CDN.

## 8. Backend structure after M4

- `app/main.py` — creates the FastAPI app, registers health, auth, staff,
  products, and inventory routers, and applies origin checking and security
  headers.
- `app/core/config.py` — Pydantic settings loaded from environment and
  `backend/.env`: `DATABASE_URL`, `TEST_DATABASE_URL`, `APP_ENV`,
  `APP_VERSION`, session cookie settings, and `ALLOWED_ORIGINS`.
- `app/core/database.py` — SQLAlchemy engine, `SessionLocal`, `Base`, `get_db`.
- `app/core/inventory.py` — shared stock constant `MAX_STOCK_QUANTITY`
  (1,000,000) and `NEAR_EXPIRY_DAYS` (90).
- `app/core/security.py` — Argon2id password helpers, shared password policy
  validation, and session-token helpers.
- `app/core/phone.py` — Iranian mobile normalization.
- `app/core/text.py` — Persian/Arabic-to-Latin digit normalization and
  digits-only barcode validation.
- `app/models/` — `Pharmacy`, `User`, `UserRole`, `UserSession`, `Product`,
  `InventoryBatch`, `StockMovement`, and `MovementType`.
- `app/schemas/auth.py` — `RegisterRequest`, `LoginRequest`, `UserOut`,
  `PharmacyOut`. `created_at` is always serialized in UTC.
- `app/schemas/staff.py` — `StaffCreateRequest` and `StaffUpdateRequest` with
  strict role and password validation.
- `app/schemas/products.py` — `ProductCreateRequest`, `ProductUpdateRequest`,
  `ProductOut`, and `ProductStatus`; enforces lengths, price/reorder limits,
  barcode normalization, and partial-update rules.
- `app/schemas/inventory.py` — receipt, count, adjustment, batch, movement,
  operation, and summary shapes; enforces quantity bounds, required adjustment
  reasons, batch-number digit normalization, and blank-note clearing.
- `app/services/auth_service.py` — registration, authentication, session
  resolution, revocation, and expected auth errors.
- `app/services/staff_service.py` — tenant-scoped listing, creation, and
  updates; role change and session revocation rules.
- `app/services/product_service.py` — tenant-scoped catalog listing, search,
  and status filters, barcode-uniqueness handling, creation, partial updates,
  and archive/restore.
- `app/services/inventory_service.py` — tenant-scoped batch listing/search,
  receiving with row locks and race retry, counts, adjustments, movement
  history, Tehran-time expiry status, and summary calculations.
- `app/api/auth.py` — thin routes for register/login/logout/me and cookie
  helpers.
- `app/api/staff.py` — thin owner-only routes for `/staff`; converts expected
  service errors into clear Persian `403`, `404`, and `409` responses.
- `app/api/products.py` — thin routes for `/products`; derives `pharmacy_id`
  from the session and maps duplicate barcode and not-found errors to Persian
  `409` and `404` responses.
- `app/api/inventory.py` — thin routes for `/inventory`; derives `pharmacy_id`
  from the session and maps inventory service errors to Persian `404`, `409`,
  and `422` responses.
- `app/api/deps.py` — `CurrentAuth`, `require_roles(...)`, `OwnerAuth`,
  `ProductViewerAuth`, `ProductEditorAuth`, and `InventoryAuth`.
- `app/api/health.py` — `/api/v1/health` and `/api/v1/ready`.
- `alembic/` — migration environment using the same settings, with migrations
  for M1 (`de3aba9328f2`, three tables), M3 (`2788b5811f34`, `products` plus
  constraints and index), and M4 (`6551c1b995d7`, `inventory_batches` and
  `stock_movements` with constraints and indexes). M2 required no schema change.
- `tests/` — pytest suite. `conftest.py` forces tests onto
  `TEST_DATABASE_URL`, refuses any database name not ending in `_test`, applies
  migrations, and truncates `stock_movements`, `inventory_batches`, `products`,
  `user_sessions`, `users`, and `pharmacies` before and after each test.

## 9. Automated tests after M4

The backend suite currently contains **56 passing tests**. The 29 M1 tests
cover health, phone normalization, registration, password hashing, login,
session expiry/revocation, CSRF origin checks, cache headers, and production
cookie flags. The 9 M2 staff tests cover staff role/tenant rules, immediate
session revocation, and two-pharmacy isolation. The 9 M3 product tests cover
catalog permissions, validation, barcode uniqueness, updates, search, archive/
restore, and isolation. The 9 M4 inventory tests add:

- Receiving new batches (with Persian batch digits normalized and safe output),
  adding to the same batch with the same expiry, and recording receipt
  movements and audit fields
- Receipt validation: archived products, past expiry in Tehran, quantity and
  note limits, missing fields, and duplicate batch-number/different-expiry
  conflicts leave existing data unchanged
- Cross-pharmacy isolation for receipts, batch counts, adjustments, movement
  history, and summaries, with `404` responses for another pharmacy's product
  or batch
- Counts, including zero-delta counts, negative and positive adjustments,
  insufficient-stock rejection, zero-delta adjustment rejection, and removal
  of edit/delete routes (`404`/`405`)
- Role rules: owner, manager, and employee can view and operate inventory while
  other pharmacy roles receive `403`, signed-out requests receive `401`, and
  bad-origin state changes receive `403`
- Expiry statuses and filters (`in_stock`, `expiring_soon`, `expired`, `all`),
  today-in-Tehran boundary behaviour, day counts, search with Persian/Latin
  digits and escaped wildcards, and deterministic ordering
- Movement history filters and limit behaviour, newest-first order, actor name
  and role, UTC timestamps, and absence of internal IDs/password data
- Summary math for in-stock, near-expiry, expired, unpriced, low-stock
  (excluding expired stock from sellable quantity), and inventory value in IRR
- Expiry-today and archived-stock behaviour: an expiry date of today is
  accepted and classified `expiring_soon`; archived products keep existing
  batches usable for counts/adjustments while new receipts are rejected

The frontend is checked with `npm run lint` and `npm run build` (TypeScript
strict checking plus Vite production build).

## 10. Local security posture and known limits

- The app database role `pharmamind_app` is not a superuser and cannot create
  databases or roles.
- The development database password is kept in `backend/.env` and ignored by
  Git. The PostgreSQL administrator password is stored outside the project
  under `%USERPROFILE%\.pharmamind\`.
- `backend/.env.example` contains placeholders only.
- Local PostgreSQL listens on localhost for development. Production deployment
  must use HTTPS, `Secure` cookies, strong secrets, a restricted database role,
  and network access controls.
- M1 deliberately does not include password reset, SMS verification, or rate
  limiting. M2 adds owner-managed staff accounts but not ownership transfer,
  multiple owners, staff invitations, self-service profile editing, or an audit
  log. M3 adds the product catalog, and M4 adds stock batches and movement
  history but not purchasing orders, full supplier accounts, or Excel
  import/export. Stock movements are append-only at the API level (no edit or
  delete routes) and the database enforces quantity/type checks, though the
  application database role still owns the tables during local development.
  Product search and batch listing currently return all matches without
  pagination and are intended for small MVP catalogs; add pagination and
  indexes before large data sets. Movement history is capped by a `limit` of up
  to 200 per request and has no cursor pagination yet. Rate limiting and
  deployment automation are part of production hardening. Permissions are
  currently role-based per module; finer-grained permissions can be added with
  future milestones.
- Interactive API docs at `/docs` are useful in development and should be
  restricted or disabled in the production configuration during hardening.
