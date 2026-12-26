# PharmaMind AI — Architecture

This document explains how the system is organized and why, using plain
language. It describes the stable MVP after **M7** (the product catalog,
inventory batches and movement history, alerts and reports, RTL Persian Excel
export/import, deterministic inventory analysis, supplier directory, customer
loyalty ledger, B2B marketplace, revocable read-only integration keys, and
production hardening with PostgreSQL-backed rate limiting and deployment
guidance) and the guardrails future work must follow. For production setup see
[`deployment.md`](deployment.md).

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
│             reports, Excel, deterministic analysis, growth,   │
│             rate-limit enforcement                            │
│  models/    SQLAlchemy table definitions                      │
│  schemas/   Pydantic request/response shapes                  │
│  core/      settings, database engine, phone, Jalali, limits, │
│             rate-limit buckets, request/response hardening    │
└───────────────────────────┬─────────────────────────────────┘
                            │ SQL through SQLAlchemy
                            ▼
┌─────────────────────────────────────────────────────────────┐
│ PostgreSQL                                                    │
│  pharmacies ──< users ──< user_sessions                       │
│      ├──< products ──< inventory_batches ──< stock_movements  │
│      ├──< stock_movements (pharmacy-scoped ledger)            │
│      ├──< suppliers                                           │
│      ├──< customers ──< loyalty_transactions                  │
│      ├──< marketplace_listings ──< marketplace_inquiries      │
│      └──< integration_api_keys                                │
│  rate_limit_buckets (global hashed counters, not tenant data) │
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
3. Accessing another pharmacy's owned record returns `404 Not Found`, so
   attackers cannot discover whether the record exists. The only intentional
   cross-pharmacy read is the marketplace's active-listing browse feed, which
   exposes only listing details and the seller pharmacy's name; management and
   inquiries stay scoped to the involved pharmacies. A role check may return
   `403` before any record lookup.
4. Tenant-owned tables use indexed `pharmacy_id` columns and composite database
   constraints where practical.
5. Cross-pharmacy isolation tests using two pharmacies are required as soon as
   staff and pharmacy-owned records exist (M2 onward).

### Current roles

The `users.role` column reserves the full role list:

| Role | Scope | Status after M7 |
|---|---|---|
| `super_admin` | Internal platform operator; `pharmacy_id` must be `NULL` | Enum reserved; secure operator provisioning not built yet |
| `owner` | Full access to their pharmacy | Created automatically by public registration; manages staff, catalog, inventory, reports, exports/imports, integrations, suppliers, customers, and marketplace listings/inquiries |
| `manager` | Day-to-day products, stock, reports, and growth tools | Created by the owner through staff management; can manage catalog, inventory, reports/exports/imports, suppliers, customers, marketplace listings, and inquiries, and view inventory analysis; cannot manage staff or integration keys (finer module permissions to be added later) |
| `employee` | Search, view stock, permitted stock operations, alerts, front-line customers | Created by the owner through staff management; views products read-only, performs inventory operations, reads alerts, views suppliers read-only, manages loyalty customers, and browses marketplace listings; analysis, reports, exports/imports, staff, integration keys, listings, and inquiries return `403` (future module permissions to be added) |
| `company_representative` | Future marketplace role | Reserved for a later phase |
| `distributor` | Future marketplace role | Reserved for a later phase |

A database check constraint enforces that `super_admin` has no pharmacy and
every other role belongs to exactly one pharmacy. Public registration ignores
any client-supplied `role` or `is_active`; it always creates an `owner` with
`is_active = true`.

Permissions are enforced on the backend. Hiding a button is never considered
security. FastAPI dependencies in `app/api/deps.py` provide `CurrentAuth`,
`require_roles(...)`, `OwnerAuth` (M2), `ProductViewerAuth` /
`ProductEditorAuth` (M3), `InventoryAuth` (M4), `ReportAuth` (M5, owner or
manager), and `IntegrationAuth` (M6, Bearer read-only integration key).
M6 owner-only key management uses `OwnerAuth`; supplier writes reuse
`ProductEditorAuth`; customer/loyalty endpoints use `InventoryAuth`; inventory
analysis uses `ReportAuth`; marketplace browsing uses `InventoryAuth`; and
listing/inquiry management uses `ReportAuth`.

M7 adds global abuse protection without changing the role split. Login,
registration, and integration feed requests consume PostgreSQL-backed
fixed-window buckets before the route handler runs; details are in section 11.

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

### Alerts and reports (implemented in M5)

`GET /api/v1/inventory/alerts` is available to any signed-in pharmacy user
(`owner`, `manager`, or `employee`, via `InventoryAuth`). Everything under
`/api/v1/reports` requires `ReportAuth` (`owner` or `manager`): employees,
other pharmacy roles, and users without a pharmacy receive `403` with
`شما به این بخش دسترسی ندارید.`; signed-out callers receive `401`. Every query
filters by the pharmacy in the session, so two pharmacies never see each
other's alerts, reports, workbook bytes, or imported products.

- **Alerts** are computed from real rows on every request using today's date in
  `Asia/Tehran`:
  - `low_stock`: active products whose sellable quantity (sum of their batches
    with `quantity_on_hand > 0` and expiry today or later) is less than their
    reorder point. `shortage` is the difference. Products with no batches count
    as sellable quantity `0`. Sorted by largest shortage, then product name.
  - `expired`: batches with stock and an expiry date before today.
  - `near_expiry`: batches with stock and an expiry from today through 90 days
    ahead.
  - Both expiry lists include archived products' existing stock (marked
    `product_is_archived`) and are sorted by expiry date, product name, batch
    number. An expired batch is never counted as sellable or near-expiry.
- **Valuation report** (`GET /api/v1/reports/valuation`) groups all batches with
  stock by product. Each row contains the product name/generic/unit and archive
  flag, purchase price in IRR, total quantity, sellable quantity (total minus
  expired), expired quantity, near-expiry quantity (a subset of sellable), and
  `inventory_value_irr = total_quantity × purchase_price_irr`. Products without
  a purchase price have `null` value; totals add only priced rows and report
  `unpriced_products` separately. Rows are sorted by name. The report also
  returns `generated_for_date` and `near_expiry_days`.
- **Movement report** (`GET /api/v1/reports/movements`) accepts optional
  `from_date` and `to_date` ISO dates. `to_date` defaults to Tehran today and
  `from_date` defaults to 29 days earlier, so the default window is 30 Tehran
  calendar days including today. Both ends are inclusive. The service turns
  each Tehran day boundary into UTC and queries `created_at` with a half-open
  interval, avoiding server-timezone bugs near midnight. The maximum window is
  366 days; a start after the end or a longer window returns `422` with a clear
  Persian `detail`. Rows are newest first and reuse the safe movement shape from
  M4. `summary` totals movement count, receipt quantity, net count delta, net
  adjustment delta, and overall net delta.

### Excel exports and validated product import (implemented in M5)

M5 adds no database tables or migration. Reports and exports are read-only
queries over the M3/M4 tables; imports create ordinary `products` rows using
the same validation rules as the M3 catalog.

- **Export endpoints:** `GET /reports/export/valuation.xlsx`,
  `GET /reports/export/batches.xlsx` (same `search`, `status`, `product_id`
  filters and ordering as the batch listing), and
  `GET /reports/export/movements.xlsx` (same date-range validation and rows as
  the movement report). Responses are `.xlsx` attachments with fixed ASCII
  filenames so Content-Disposition stays simple, while sheet names and headers
  are Persian.
- **Workbook design:** `app/services/excel_service.py` builds workbooks with
  `openpyxl`. Every worksheet is right-to-left, uses Tahoma, has a frozen header
  row, and uses Persian headers. Jalali dates come from `app/core/jalali.py`
  (pure Python, aligned with the frontend calendar logic). Timestamps are
  rendered as Tehran Jalali date and time. Numeric cells use `#,##0`; IRR prices
  are displayed in whole toman. The valuation workbook has a main sheet plus
  `خلاصه` totals; the movements workbook has the ledger plus a `خلاصه` summary;
  the batches workbook has one sheet. Every string cell is forced to a plain
  string data type so text beginning with `=` cannot execute as a formula when
  opened in Excel.
- **Template:** `GET /reports/import/products/template.xlsx` returns a
  `محصولات` sheet with the 11 Persian headers (in fixed order) and a `راهنما`
  guidance sheet. The 11 fields are name, generic name, barcode, category,
  manufacturer, packaging, unit, shelf location, purchase price in toman,
  selling price in toman, and reorder point.
- **Upload checks:** `POST /reports/import/products` accepts multipart `file`.
  Only filenames ending in `.xlsx` are accepted; empty files, unreadable
  workbooks, and files over 2 MiB are rejected (`422`, `413`). Before XML
  parsing, the service inspects the ZIP container and rejects archives with more
  than 500 entries or more than 20 MiB total uncompressed size, limiting
  archive-expansion and entity-expansion attack surface. `openpyxl` reads the
  workbook with `read_only=True, data_only=True`, and `defusedxml` is installed
  so it is used automatically for XML parsing.
- **Workbook structure:** the reader chooses the sheet named `محصولات` or the
  first sheet, reads the first row as headers, ignores trailing blank header
  cells, skips fully blank rows, rejects more than 500 data rows, and requires
  all 11 headers exactly once in any column order. Header matching trims and
  collapses spaces, normalizes Arabic/Persian yeh and kaf variants, and treats
  ZWNJ as a space. Missing, duplicated, or unknown headers, an empty workbook,
  or an empty data sheet are rejected with Persian messages.
- **Row rules:** each row is validated before any insert. Name is required
  (2–200 characters); optional text fields have explicit length limits; unit
  defaults to `عدد` and reorder point to `0`. Barcodes are normalized to 4–64
  digits with Persian/Latin digit support. Prices are optional whole toman
  amounts from `0` to `100,000,000,000,000`, converted ×10 to IRR; decimals,
  negatives, booleans, and non-numeric values are rejected. Duplicate barcodes
  inside the file are reported on the later row. At most 20 error messages are
  returned, each with its Persian row number, followed by a notice that more
  errors may exist. Existing-pharmacy barcode conflicts are also reported with
  row numbers.
- **Atomic import:** after all rows validate, barcodes are checked against the
  pharmacy (including archived products). All new `Product` rows are added and
  committed in one transaction; any failure or a database `IntegrityError`
  (for example, concurrent imports with the same barcode) rolls back the whole
  import and returns a Persian error (`409` for the unique-constraint fallback).
  A successful import returns `201` with `imported_count`. Imported products
  always belong to the session's pharmacy and start active; request data cannot
  set `pharmacy_id` or `is_archived`.

### Suppliers and loyalty customers (implemented in M6)

M6 adds the first two growth modules. Both are pharmacy-owned: every query
filters by the session's `pharmacy_id`, response shapes omit `pharmacy_id` and
internal IDs, and records are archived rather than deleted.

- **Suppliers** (`suppliers`): name, optional contact name, compact phone,
  email, address, and notes. Names are unique per pharmacy across active and
  archived rows (database `UNIQUE (pharmacy_id, name)` plus a friendly `409`).
  Every signed-in staff role can list/search suppliers
  (`GET /api/v1/suppliers`, `InventoryAuth`), while adding, editing, archiving,
  and restoring require owner/manager (`ProductEditorAuth`). `PATCH` is partial
  and cannot delete. Search escapes `%`/`_`, matches all text fields, and
  supports Persian/Latin digits.
- **Customers** (`customers`): full name, canonical Iranian mobile number,
  optional notes, `loyalty_points` (0–10,000,000), and archive flag. Mobiles are
  unique per pharmacy across active and archived customers. All signed-in staff
  can view and manage customers (`InventoryAuth`). No patient, prescription, or
  visit data is stored.
- **Loyalty ledger** (`loyalty_transactions`): append-only rows with pharmacy,
  customer, acting user, type (`earn`, `redeem`, `adjustment`), signed delta,
  resulting `points_after`, mandatory note (2–300 characters), and UTC time.
  Database checks enforce sign rules (`earn > 0`, `redeem < 0`,
  `adjustment ≠ 0`) and bounds. A points request locks the customer row, checks
  archived status and the 0–10,000,000 balance bounds, writes one ledger row,
  and updates the customer balance in one transaction. There are no edit/delete
  routes for ledger entries; the ledger is the auditable record of every point
  change and never touches stock or sales data.

### Deterministic inventory analysis (implemented in M6)

`GET /api/v1/intelligence/inventory-analysis` is available to owner/manager
(`ReportAuth`) with `window_days` from 7 to 180 (default 30); employees and
signed-out callers get `403`/`401`. The same calculation powers the Bearer feed
`GET /api/v1/integrations/feed/inventory-analysis`.

The analysis is deliberately rule-based, not an LLM feature. `app/services/
intelligence_service.py` reads only the session pharmacy's products, in-stock
batches, and stock movements inside the Tehran day window, then returns:

- `analysis_mode: "deterministic"` and `generated_for_date` (Tehran today).
- `summary`: active/archived products, in-stock batches, low-stock products,
  expired/near-expiry batch counts, inventory/expired/near-expiry values (IRR,
  priced rows only), unpriced products, and dead-stock count/value.
- `reorder_recommendations`: for each active product whose non-expired sellable
  quantity is below `reorder_point`, `shortage = reorder_point - sellable`,
  `recent_reduction_quantity` = sum of negative stock movements in the window
  (recorded counts/adjustments, not sales), and
  `recommended_order_quantity = min(1,000,000, max(shortage, recent_reduction))`.
- `expiry_risks`: expired batches and batches expiring today through 90 days
  ahead, with day counts and values when a purchase price exists.
- `dead_stock`: active products with sellable stock and no recorded reduction
  in the window.
- `data_quality`: active products missing purchase price, selling price, or
  barcode.
- `insights`: 4–5 deterministic Persian sentences built only from the numbers
  above, plus a non-medical `disclaimer`.

No external model or network service is called, no stock/price/medicine facts
are invented, and the response cannot read another pharmacy's rows. The output
is explanatory decision support, not patient diagnosis, prescribing, or
treatment advice. The API's `Cache-Control: no-store` header is applied by the
shared middleware.

### B2B marketplace (implemented in M6)

The marketplace lets pharmacies advertise surplus stock to each other. It is
intentionally cross-pharmacy for **active listing browse** only; all mutations,
own-listing lists, and inquiries remain scoped to the pharmacy or pharmacies
involved.

- **Listings** (`marketplace_listings`): title, optional generic name,
  category, description, quantity (1–1,000,000), unit, `unit_price_irr` in IRR,
  optional expiry date, status (`active`/`closed`), seller pharmacy, creator,
  `price_recorded_at`, and timestamps. Prices are seller-reported and
  unverified: the output carries `price_source: "seller_reported"`, the seller
  pharmacy name, and the price timestamp; UI labels must keep that distinction.
- **Price timestamp behavior:** `price_recorded_at` starts at creation and is
  refreshed only when a `PATCH` payload explicitly contains `unit_price_irr`.
  Title, description, status, quantity, unit, or expiry edits preserve it. The
  frontend builds a diff payload so unchanged prices are not resent.
- **Visibility and search:** `GET /marketplace/listings` is open to all staff
  (`InventoryAuth`) and returns only `active` listings from all pharmacies,
  newest first, with bounded escaped search over listing text and seller name
  and Persian/Latin digit variants. `GET /marketplace/listings/mine` and
  create/edit/close/reopen are owner/manager (`ReportAuth`) and filter by the
  session pharmacy. There is no delete route; unknown or other-pharmacy IDs
  return `404`.
- **Inquiries** (`marketplace_inquiries`): a buyer pharmacy sends quantity and
  a message (5–500 characters) for another pharmacy's active listing. Rules:
  no own-listing inquiries, no closed listings, quantity cannot exceed the
  listed quantity, and only one pending inquiry per buyer pharmacy/listing.
  Statuses are `pending`, `accepted`, `declined`, and `withdrawn`; the seller
  accepts/declines pending inquiries (acceptance is blocked if the listing is
  closed), the buyer withdraws its own pending inquiry, and resolved inquiries
  cannot change again. `GET /marketplace/inquiries?scope=received|sent` returns
  only one side's inquiries. Wrong transitions return `409`, over-quantity
  `422`, and unknown/not-involved inquiries `404`.
- **No transaction side effects:** the marketplace stores listings and
  inquiries only. There is no payment, escrow, delivery, stock adjustment, or
  loyalty change, and listings/inquiries are never deleted. Coordination and
  verification of goods, licences, and payment happen between pharmacies
  outside the platform.

### Integration API keys and external feeds (implemented in M6)

Owners can issue read-only keys for external systems via
`/api/v1/integrations/api-keys` (`OwnerAuth`; managers/employees `403`,
signed-out `401`). A key is `pmk_` plus a 256-bit random URL-safe secret. Only
its SHA-256 hash and first 12 characters (for display) are stored; the plaintext
appears once in the creation response and is never returned again or logged.
Keys carry scopes `alerts:read` and `analysis:read`, allow at most 10 active keys
per pharmacy (`409` on the 11th), and revocation is immediate and idempotent.
Unknown/cross-pharmacy key IDs return `404`. Duplicate names are allowed.

`IntegrationAuth` in `app/api/deps.py` resolves `Authorization: Bearer pmk_…`:
missing, malformed, unknown, or revoked keys return `401`
`کلید اتصال معتبر نیست یا لغو شده است.` with `WWW-Authenticate: Bearer`.
`GET /api/v1/integrations/feed/alerts` reuses the M5 alert calculation and
`GET /api/v1/integrations/feed/inventory-analysis` reuses the M6 deterministic
analysis, both scoped to the key's pharmacy; successful calls update
`last_used_at`. Keys have no write access. M7 adds PostgreSQL-backed rate limits
for both feeds: 120 requests per minute per client IP (checked before key
lookup, so invalid-token guessing is throttled) and 120 per minute per key
(checked after authentication, before `last_used_at` is updated). Exceeding a
limit returns `429` with `Retry-After` instead of `200`/`401`; key management
endpoints remain protected by the owner session.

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

1. Validate input, normalize the mobile number, and consume one unit from the
   `register-ip` rate-limit bucket (default 10 per hour per client IP).
2. Reject with `409 Conflict` if the mobile number already exists, including
   when typed in a different format.
3. Hash the password.
4. In one database transaction, insert the pharmacy, its owner user, and a
   session row. A database uniqueness constraint is the final guard against two
   simultaneous registrations with the same mobile number.
5. Set the session cookie and return the safe user/pharmacy representation.

### Login flow

`POST /api/v1/auth/login`:

1. Consume the per-IP login request bucket (default 60 per 15 minutes).
2. Normalize the mobile number, consume the per-mobile failed-login bucket
   (default 10 per 15 minutes), and look up the user. When the bucket is
   already exhausted the request returns `429` before the expensive password
   check.
3. If the user does not exist, verify the supplied password against a dummy
   Argon2id hash so unknown numbers take comparable time.
4. If the password is wrong or the account is inactive, return the same generic
   `401` message: `شماره موبایل یا رمز عبور نادرست است.` The attempt stays
   counted in the mobile bucket.
5. On success, clear the mobile bucket so only failures consume its allowance,
   optionally re-hash, update `last_login_at`, create a new session row, set
   the cookie, and return the user.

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
  `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(),
  microphone=(), geolocation=()`. In production, responses also include
  `Strict-Transport-Security: max-age=31536000`.
- A middleware cap rejects requests whose `Content-Length` exceeds
  `MAX_REQUEST_BODY_BYTES` (default 4 MB) with `413` and the Persian message
  `حجم درخواست بیش از حد مجاز است.` before routing. The Excel import upload
  keeps its own 2 MiB file-size check.
- In production, set `ALLOWED_ORIGINS` to the real HTTPS origin (or leave it
  empty for same-origin deployments) and run behind HTTPS. `APP_ENV=production`
  makes the session cookie `Secure`; `validate_production_settings` refuses to
  start the API when any configured origin is not `https://`.

### Planning notes

Login and registration rate limiting / lockout are implemented in M7 (see
section 11). Password reset, mobile ownership verification (SMS OTP), and
two-factor authentication are not built yet; they should be added only when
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
- Excel workbooks follow the same convention: exported price columns are
  converted from IRR to whole toman, and imported toman prices are validated
  and multiplied by 10 before storage. Numeric cells use thousands separators
  for reading, but stored values remain whole integers.
- Marketplace prices use `unit_price_irr` (whole IRR, 0–10¹⁵) and the interface
  accepts/display toman ×10. They are always presented as seller-reported and
  unverified alongside `price_recorded_at`; the platform does not claim they
  are official market prices.
- Conversions and Persian number formatting live in helper modules under
  `frontend/src/lib/`, not scattered through components. Backend formatting for
  workbooks lives in `app/core/jalali.py` and `app/services/excel_service.py`.

### Dates and times

- Timestamps such as `created_at` are stored as timezone-aware UTC values
  (`TIMESTAMPTZ`) and displayed in `Asia/Tehran`.
- An expiry date is a calendar date, not a moment in time, so it is stored as
  `DATE`.
- The API accepts and returns ISO dates. Users see and enter Jalali dates in the
  interface through helper functions in `frontend/src/lib/format.ts`
  (Jalali↔Gregorian conversion, month lengths, leap years, Tehran "today", and
  formatting). The server uses `ZoneInfo("Asia/Tehran")` for expiry comparisons,
  "today", and report day boundaries, and the backend depends on `tzdata` so
  that zone is available on Windows and minimal deployments. `app/core/jalali.py`
  mirrors the calendar conversion in pure Python for Excel export text.
- Report date ranges are Tehran calendar dates, inclusive at both ends. They are
  converted to UTC half-open intervals before querying `created_at`. When dates
  are omitted, the movement report uses the last 30 days (today minus 29 days
  through today); the maximum supported range is 366 days.
- Inventory analysis uses a Tehran calendar window of 7–180 days (default 30),
  with the same Tehran-day-to-UTC conversion for recorded stock reductions;
  expiry comparisons use Tehran today and the 90-day near-expiry boundary.
- Input digits may be Persian or English; forms normalize them before sending
  or let the backend normalize them. Imported Excel prices and reorder points
  accept Persian/Latin digits and numeric cells, and exported dates/numbers are
  formatted with Persian digits.

### Product, inventory, report, and growth data (M3–M7)

```text
pharmacies ──< users
     │
     ├──< user_sessions
     │
     ├──< products ──< inventory_batches ──< stock_movements
     │
     ├──< suppliers
     ├──< customers ──< loyalty_transactions
     ├──< marketplace_listings ──< marketplace_inquiries
     └──< integration_api_keys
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
- Suppliers are now full pharmacy-owned records (M6), not just movement notes.
  Purchasing orders, supplier invoicing, and demand forecasting remain future
  work. The dashboard shows real catalog and inventory statistics from these
  tables, with `—` only while data is loading or unavailable.
- M5 adds no new tables or migration. Alerts, valuation, movement reports, and
  workbook exports are computed directly from `products`,
  `inventory_batches`, and `stock_movements` filtered by the session's
  pharmacy. Validated Excel import writes to the existing `products` table
  through the same product validation rules, in one all-or-nothing transaction.
  `app/core/reports.py` centralizes limits: 2 MiB upload, 20 MiB uncompressed
  archive data, 500 archive entries, 500 product rows, 20 displayed errors,
  toman price ceiling `100,000,000,000,000`, reorder point ceiling `1,000,000`,
  366-day maximum report range, and 30-day default range.
- M6 adds six pharmacy-scoped tables:
  - `suppliers`: unique `(pharmacy_id, name)`, nullable contact details,
    `is_archived`, timestamps, and a pharmacy/archive index.
  - `customers`: canonical mobile with unique `(pharmacy_id, mobile_number)`,
    `loyalty_points` constrained to 0–10,000,000, `is_archived`, timestamps,
    and a pharmacy/archive index.
  - `loyalty_transactions`: append-only ledger rows linked to pharmacy/customer/
    actor with type/delta check constraints, `points_after` bounds, mandatory
    note, UTC time, and pharmacy/customer/time indexes.
  - `marketplace_listings`: seller pharmacy, creator, listing details,
    `unit_price_irr` and `quantity` range checks, status (`active`/`closed`),
    `price_recorded_at`, timestamps, and status/seller indexes.
  - `marketplace_inquiries`: listing, buyer pharmacy, creator, quantity range
    check, message, status (`pending`/`accepted`/`declined`/`withdrawn`),
    timestamps, and buyer/listing status indexes.
  - `integration_api_keys`: pharmacy, creator, name, unique `key_hash`, display
    `key_prefix`, nullable `last_used_at`/`revoked_at`, timestamps, and
    pharmacy index. No plaintext key is stored.
  `app/core/growth.py` centralizes M6 limits: loyalty cap/delta `10,000,000`,
  marketplace price ceiling `10^15` and quantity `1,000,000`, analysis window
  `7–180` days (default `30`), key prefix/length, key scopes, and 10 active keys
  per pharmacy.
- M7 adds one global, non-tenant table:
  - `rate_limit_buckets`: primary key `key` (for example
    `login-mobile:<32 hex chars>` containing a SHA-256 prefix of the identifier,
    never the raw IP/mobile/key ID), `window_started_at`, `expires_at`,
    `request_count` (check constraint `>= 1`), and an index on `expires_at`.
    Rows are updated atomically with `INSERT … ON CONFLICT DO UPDATE`; an
    expired row restarts the window. Expired rows are deleted opportunistically
    (at most every five minutes). See section 11.

## 6. AI guardrails (implemented in M6 analysis; rules for future models)

M6's inventory analysis is the first implemented analytics feature and follows
the guardrails directly: it is deterministic, uses permission-checked queries,
returns structured facts plus rule-based Persian sentences, and calls no
external LLM. When language-model or forecasting features are added later:

1. Analytics are calculated with deterministic, permission-checked database
   queries first (for example: low-stock items, 90-day expiry list, reorder
   quantity).
2. The language model receives only those structured, authorized facts and
   turns them into a clear Persian answer with the numbers and time range used.
3. The model never receives unrestricted database access and never invents
   medicine facts, prices, or stock levels.
4. Price records always carry their source and update timestamp. Unofficial
   channels are never treated as verified pricing data; marketplace prices are
   explicitly `seller_reported` and unverified.
5. The assistant refuses patient diagnosis, prescribing, or treatment advice.

## 7. Frontend structure after M7

- `src/main.tsx` — wraps the app in `BrowserRouter` and `AuthProvider`.
- `src/App.tsx` — routes:
  - `/login` and `/register` are public-only; signed-in users are sent to `/`.
  - `/` is protected; signed-out visitors are sent to `/login`.
  - `/products` is protected by `RequireAuth`; any signed-in pharmacy user may
    open it. The page itself adapts to the role, while the API enforces write
    permissions.
  - `/inventory` is protected by `RequireAuth`; any signed-in pharmacy user may
    open it and perform stock operations, with the backend enforcing roles.
  - `/reports` is protected by `RequireAuth`; any signed-in pharmacy user may
    open it. All staff see alerts; owner/manager also see valuation, movements,
    and Excel export/import tabs, while employees see only alerts and an access
    note. The backend enforces the same split.
  - `/intelligence` is protected by `RequireAuth`; owner sees four tabs
    (analysis, suppliers, customers, integrations), manager sees three (no
    integrations), and employee sees two (suppliers read-only, customers
    manageable). The page adapts to the role while the backend enforces the
    same split.
  - `/marketplace` is protected by `RequireAuth`; owner/manager see three tabs
    (browse active listings, own listings, purchase inquiries), while employee
    sees browse only with a read-only note and no tab strip. The backend
    enforces the same split.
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
  and role-aware navigation. «محصولات», «موجودی و انبار», «تحلیل هوشمند»,
  «بازارگاه», and «گزارش‌ها» are live for every signed-in user; the pages adapt
  their tabs/actions to the role, staff management appears only for owners, and
  settings remains marked as coming soon. The sidebar footer says the stable
  release is ready to deploy. Hiding links is convenience only; the API
  enforces permissions.
- `src/pages/DashboardPage.tsx` — protected workspace dashboard:
  - Real account details from the authenticated session
  - Live health/readiness status with retry
  - Real active and archived product counts and real inventory summary values
    (inventory value in toman, low-stock active products, and near-expiry
    batches within 90 days), loaded together with `Promise.allSettled`; each
    card shows `—` only while loading or when its request fails
  - Role-aware catalog and inventory call-to-action buttons, reports,
    intelligence, and marketplace links for every signed-in staff role, plus
    owner staff-management call-to-action
  - Completed milestone roadmap (all eight M0–M7 steps marked done) and version
    `0.8.0` from the shared app info module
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
- `src/pages/ReportsPage.tsx` — role-aware alerts, reports, and Excel workspace:
  - Header with «به‌روزرسانی همه» and role tabs: alerts, valuation, movements,
    and Excel/import. Employees see only the alerts tab and a note that reports
    and Excel are limited to owners and managers; other roles see a no-access
    card
  - Alerts tab: summary cards plus low-stock, expired, and near-expiry lists
    with product/batch details, Jalali expiry dates, day counts, shortages, and
    empty states
  - Valuation tab: totals cards, product table with quantities and toman
    values, «ثبت نشده» for unpriced products, report date, and a shortcut to the
    Excel tab
  - Movements tab: Jalali day/month/year selectors for start and end (default
    last 30 Tehran days), client validation for start-after-end and the 366-day
    cap, apply/reset controls, summary cards, newest-first table with actor
    role labels, and Excel download for the active range
  - Excel/import tab: valuation download, batch download with search and expiry
    status filter, movement-range download, template download, and a product
    import form with a Persian custom file chooser, client-side extension/size
    checks, multiline Persian server errors, success notice, and refreshed
    alerts/reports after import
  - Loading, retry, and error states; no fabricated stats; RTL layout audited
    from 1440 px down to 320 px
- `src/pages/IntelligencePage.tsx` — role-aware growth workspace at
  `/intelligence`:
  - Analysis tab (owner/manager): summary metric cards, window selector
    (7–180 days), reorder recommendation table, expiry-risk list with Jalali
    dates, dead-stock list, data-quality counts, Persian insights, and
    non-medical disclaimer; loading/error/empty states and no fabricated data
  - Suppliers tab: search, active/archived/all filter, refresh, add/edit form
    (name, contact, phone, email, address, notes), archive/restore with
    confirmation, notices and errors; employees see the list with a read-only
    note and no write controls
  - Customers tab (all staff): search, active/archived/all filter, enroll/edit
    form with canonical mobile display, archive/restore, customer selection,
    points form (earn/redeem/adjustment with signed input and mandatory note),
    and newest-first ledger with actor name/role and Jalali timestamps
  - Integrations tab (owner only): create named key, one-time secret display
    with copy/manual-fallback and warning, key metadata list (prefix, scopes,
    status, creator, last-used/revoked times), refresh, and two-step revoke
    confirmation
  - Tabs and actions adapt to role (owner 4, manager 3, employee 2) while the
    backend enforces the same permissions
- `src/pages/MarketplacePage.tsx` — role-aware B2B marketplace at
  `/marketplace`:
  - Browse tab (all staff): search, refresh, listing cards with seller
    pharmacy name, quantity, toman price, expiry, explicit
    «اعلامی فروشنده · تأییدنشده» label and price timestamp; own listings show
    a management hint instead of an inquiry form
  - Inquiry form on other pharmacies' listings (owner/manager) with quantity
    and message validation, plus seller/buyer notice text explaining that
    coordination happens outside the platform
  - Own listings tab (owner/manager): publish form, active/closed/all filter,
    edit with diff-only payload (so non-price edits preserve
    `price_recorded_at`), close/reopen, and status notices
  - Purchase inquiries tab (owner/manager): received/sent scope switch,
    status badges, seller accept/decline and buyer withdraw actions with
    notices, and no payment/stock side effects
  - Employee view: browse only, read-only note, no tab strip, and no
    management/inquiry buttons
- `src/lib/api.ts` — typed fetch client, includes cookies, supports `PATCH`,
  multipart `FormData` uploads, and authenticated blob downloads with
  `Content-Disposition` filename parsing; converts server errors (including
  string `422` `detail` messages) and network failures into Persian `ApiError`
  messages. Includes catalog, inventory, and report clients: `listProducts`,
  `createProduct`, `updateProduct`, `listInventoryBatches`, `receiveStock`,
  `countInventoryBatch`, `adjustInventoryBatch`, `listStockMovements`,
  `getInventorySummary`, `getInventoryAlerts`, `getValuationReport`,
  `getMovementReport`, `downloadValuationExcel`, `downloadBatchesExcel`,
  `downloadMovementsExcel`, `downloadProductImportTemplate`,
  `importProducts`, plus M6 clients `listSuppliers`, `createSupplier`,
  `updateSupplier`, `listCustomers`, `createCustomer`, `updateCustomer`,
  `listLoyaltyTransactions`, `addLoyaltyTransaction`, `getInventoryAnalysis`,
  `listMarketplaceListings`, `listMyListings`, `createMarketplaceListing`,
  `updateMarketplaceListing`, `listInquiries`, `createInquiry`, `updateInquiry`,
  `listIntegrationApiKeys`, `createIntegrationApiKey`, and
  `revokeIntegrationApiKey`.
- `src/lib/app-info.ts` — shared application version (`0.8.0`) displayed in the
  UI.
- `src/lib/format.ts` — Persian/Latin digit conversion, Iranian mobile
  normalization and display formatting, Jalali↔Gregorian conversion helpers
  and Jalali date formatting, toman↔IRR conversion and formatting, signed
  quantity parsing/formatting, and barcode/reorder-point/quantity input
  parsing.
- `src/lib/labels.ts` — Persian role names.
- `src/components/` — reusable brand mark, auth visual frame, form field,
  password input, form alert, form notice, loading view (`StateBlocks` with
  loading/error/empty/metric components shared by M6 pages), and workspace
  shell.

All layout uses logical CSS properties and RTL-native flex/grid. The Vazirmatn
font is bundled locally through `@fontsource-variable/vazirmatn`; the app does
not depend on an external font CDN.

## 8. Backend structure after M7

- `app/main.py` — calls `validate_production_settings` at startup, creates the
  FastAPI app, registers health, auth, staff, products, inventory, reports,
  suppliers, customers, marketplace, intelligence, and integrations routers,
  maps `RateLimitExceeded` to `429` with `Retry-After` and rate-limit headers,
  applies origin checking, the `Content-Length` request body cap (`413`), and
  security headers (including `Permissions-Policy` and production HSTS). When
  `FRONTEND_DIST_DIR` is set it also mounts `/assets` and serves the built SPA
  with client-route fallback while keeping unknown `/api/...` paths as JSON
  `404`s.
- `app/core/config.py` — Pydantic settings loaded from environment and
  `backend/.env`: `DATABASE_URL`, `TEST_DATABASE_URL`, `APP_ENV`, `APP_VERSION`,
  session cookie settings, `ALLOWED_ORIGINS`, optional `FRONTEND_DIST_DIR`, M7
  `RATE_LIMIT_*` settings, and `MAX_REQUEST_BODY_BYTES`.
  `validate_production_settings` rejects non-`https://` allowed origins when
  `APP_ENV=production`.
- `app/core/database.py` — SQLAlchemy engine, `SessionLocal`, `Base`, `get_db`.
- `app/core/inventory.py` — shared stock constant `MAX_STOCK_QUANTITY`
  (1,000,000) and `NEAR_EXPIRY_DAYS` (90).
- `app/core/growth.py` — M6 limits and constants: `MAX_LOYALTY_POINTS`
  (10,000,000), marketplace price/quantity limits, analysis window
  (`7–180` days, default `30`), API key prefix/display length/scopes, and
  `MAX_ACTIVE_API_KEYS_PER_PHARMACY` (10).
- `app/core/jalali.py` — pure-Python Jalali calendar conversion and Persian
  digit/number formatting used in workbook exports.
- `app/core/reports.py` — shared report/import limits (range days, upload and
  archive sizes, row/error limits, toman and reorder ceilings) and the Persian
  import column definitions.
- `app/core/security.py` — Argon2id password helpers, shared password policy
  validation, and session-token helpers.
- `app/core/rate_limit.py` — M7 fixed-window limiter: SHA-256 bucket keys,
  atomic PostgreSQL upsert/count (`consume_limit` / `enforce_limit`),
  `RateLimitExceeded` (limit, retry-after, reset time), opportunistic expired
  row cleanup, and `clear_bucket` for successful-login resets.
- `app/core/phone.py` — Iranian mobile normalization.
- `app/core/text.py` — Persian/Arabic-to-Latin digit normalization and
  digits-only barcode validation.
- `app/models/` — `Pharmacy`, `User`, `UserRole`, `UserSession`, `Product`,
  `InventoryBatch`, `StockMovement`, `MovementType`, plus M6 `Supplier`,
  `Customer`, `LoyaltyTransaction`, `LoyaltyTransactionType`,
  `MarketplaceListing`, `MarketplaceInquiry`, `ListingStatus`, `InquiryStatus`,
  `IntegrationApiKey`, and M7 `RateLimitBucket`.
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
- `app/schemas/reports.py` — alert shapes (`InventoryAlertsOut`,
  `LowStockAlertOut`, `BatchAlertOut`), valuation (`InventoryValuationReportOut`,
  `ValuationRowOut`, `ValuationTotalsOut`), movement report
  (`StockMovementReportOut`, `MovementReportSummaryOut`), and
  `ProductImportResultOut`.
- `app/schemas/suppliers.py` — supplier create/update/output shapes with
  trimmed text, digit-normalized compact phone validation, email validation,
  and partial-update null rules.
- `app/schemas/customers.py` — customer create/update/output, ledger entry
  create/output, and loyalty operation shapes with canonical mobile,
  transaction sign rules, note bounds, and partial-update rules.
- `app/schemas/intelligence.py` — deterministic analysis summary, reorder,
  expiry-risk, dead-stock, data-quality, and response shapes.
- `app/schemas/marketplace.py` — listing create/update/output and inquiry
  create/update/output shapes with price/quantity limits, expiry/partial-update
  rules, and `price_source: "seller_reported"`.
- `app/schemas/integrations.py` — API key create request, safe metadata output,
  and one-time secret creation response.
- `app/services/auth_service.py` — registration, authentication, session
  resolution, revocation, expected auth errors, and M7 register/login rate-limit
  enforcement (per-IP register, per-IP login, per-mobile failed logins cleared on
  success).
- `app/services/staff_service.py` — tenant-scoped listing, creation, and
  updates; role change and session revocation rules.
- `app/services/product_service.py` — tenant-scoped catalog listing, search,
  and status filters, barcode-uniqueness handling, creation, partial updates,
  and archive/restore.
- `app/services/inventory_service.py` — tenant-scoped batch listing/search,
  receiving with row locks and race retry, counts, adjustments, movement
  history, Tehran-time expiry status, and summary calculations.
- `app/services/report_service.py` — tenant-scoped alert calculations,
  valuation grouping, movement report range resolution/Tehran UTC bounds,
  archive pre-checks, workbook row/header parsing, row validation, duplicate
  checks, and all-or-nothing import.
- `app/services/excel_service.py` — openpyxl workbook builders for valuation,
  batch, movement, and template exports with RTL sheets, Persian headers,
  Tahoma styling, Jalali text, toman conversion, numeric formats, and
  formula-safe plain-text string cells.
- `app/services/supplier_service.py` — tenant-scoped supplier listing/search,
  duplicate-name checks (including `IntegrityError` fallback), creation,
  partial updates, and archive/restore.
- `app/services/customer_service.py` — tenant-scoped customer listing/search,
  mobile-uniqueness handling, archive/restore, and transactional points
  ledger writes with row locking, archived/balance/cap checks, and safe actor
  output.
- `app/services/intelligence_service.py` — deterministic, tenant-scoped
  inventory analysis: reorder math, expiry risks, dead stock, data quality,
  rule-based Persian insights, and disclaimer; no external LLM call.
- `app/services/marketplace_service.py` — listing browse/search, owned listing
  lifecycle, `price_recorded_at` refresh only on explicit price updates,
  inquiry creation/visibility/state transitions, and marketplace error types.
- `app/services/integration_service.py` — `pmk_` token generation, SHA-256
  hashing, prefix display, active-key limit, idempotent revocation, Bearer key
  authentication, `last_used_at` updates, and M7 per-IP/per-key feed rate
  limits.
- `app/api/auth.py` — thin routes for register/login/logout/me, session cookie
  helpers, and passing the client IP for M7 rate limiting.
- `app/api/staff.py` — thin owner-only routes for `/staff`; converts expected
  service errors into clear Persian `403`, `404`, and `409` responses.
- `app/api/products.py` — thin routes for `/products`; derives `pharmacy_id`
  from the session and maps duplicate barcode and not-found errors to Persian
  `409` and `404` responses.
- `app/api/inventory.py` — thin routes for `/inventory`; derives `pharmacy_id`
  from the session and maps inventory service errors to Persian `404`, `409`,
  and `422` responses. Includes `GET /inventory/alerts`.
- `app/api/reports.py` — thin routes for `/reports`; valuation, movement
  report, Excel export downloads, template download, and validated multipart
  product import; maps report/import exceptions to Persian `404`/`409`/`413`/
  `422` responses and reads uploads with a hard size cap.
- `app/api/suppliers.py` — thin `/suppliers` routes using `InventoryAuth` for
  listing and `ProductEditorAuth` for create/update; maps duplicate-name `409`.
- `app/api/customers.py` — thin `/customers` routes using `InventoryAuth`;
  creates customers and points ledger entries, lists ledger entries, and maps
  Persian `404`/`409` errors for not-found, duplicate mobile, archived, and
  balance/limit failures.
- `app/api/intelligence.py` — thin `GET /intelligence/inventory-analysis` route
  using `ReportAuth` with bounded `window_days`.
- `app/api/marketplace.py` — thin `/marketplace` routes: browse listings with
  `InventoryAuth`; owned listings, inquiries, and mutations with `ReportAuth`;
  maps marketplace service errors to clear Persian `404`/`409`/`422` details.
- `app/api/integrations.py` — owner-only key list/create/revoke routes and
  read-only Bearer alert/analysis feed routes using `IntegrationAuth`; maps the
  active-key limit to `409` and missing keys to `404`/`401`.
- `app/api/deps.py` — `CurrentAuth`, `require_roles(...)`, `OwnerAuth`,
  `ProductViewerAuth`, `ProductEditorAuth`, `InventoryAuth`, `ReportAuth`
  (owner or manager), and `IntegrationAuth` (M6 Bearer key resolution with
  `401` and `WWW-Authenticate: Bearer`; M7 passes the client IP for feed rate
  limiting).
- `app/api/health.py` — `/api/v1/health` and `/api/v1/ready`.
- `alembic/` — migration environment using the same settings, with migrations
  for M1 (`de3aba9328f2`, three tables), M3 (`2788b5811f34`, `products` plus
  constraints and index), M4 (`6551c1b995d7`, `inventory_batches` and
  `stock_movements` with constraints and indexes), and M6 (`f61989758ae9`,
  `suppliers`, `customers`, `loyalty_transactions`, `marketplace_listings`,
  `marketplace_inquiries`, and `integration_api_keys` with constraints,
  unique keys, and indexes), and M7 (`0f7ac40346d1`, `rate_limit_buckets` with
  its `request_count >= 1` check and `expires_at` index). M2 and M5 required no
  schema change.
- `tests/` — pytest suite. `conftest.py` forces tests onto
  `TEST_DATABASE_URL`, refuses any database name not ending in `_test`, applies
  migrations, and truncates `rate_limit_buckets`, `loyalty_transactions`,
  `marketplace_inquiries`, `marketplace_listings`, `integration_api_keys`,
  `customers`, `suppliers`, `stock_movements`, `inventory_batches`,
  `user_sessions`, `users`, `products`, and `pharmacies` before and after each
  test.

## 9. Automated tests after M7

The backend suite currently contains **94 passing tests**. The 29 M1 tests
cover health, phone normalization, registration, password hashing, login,
session expiry/revocation, CSRF origin checks, cache headers, and production
cookie flags. The 9 M2 staff tests cover staff role/tenant rules, immediate
session revocation, and two-pharmacy isolation. The 9 M3 product tests cover
catalog permissions, validation, barcode uniqueness, updates, search, archive/
restore, and isolation. The 9 M4 inventory tests cover receipts, counts,
adjustments, expiry boundaries/statuses, history, summary math, roles, and
isolation. The 18 M5 tests add:

- Alert math and ordering: low-stock active products from sellable quantity
  excluding expired stock, expired and near-expiry batches with today/90-day
  boundaries, archived product handling, expiry-date sorting, and consistency
  with summary totals
- Valuation rows and totals: product grouping across batches, sellable/expired/
  near-expiry quantities, IRR value in toman terms, unpriced products excluded
  from totals but counted separately, archived products with stock, and empty
  state
- Movement report: default 30 Tehran days, explicit inclusive ranges, Tehran
  day boundaries converted to UTC, newest-first order, summary calculations,
  start-after-end and over-366-day `422` errors
- Jalali helper outputs for known dates and leap-year/month-length cases
- Excel exports for valuation, batches (filters/search), and movements (range):
  `.xlsx` bytes, RTL sheet views, Persian headers, Tahoma, Jalali date text,
  toman conversion, numeric cells, summary/guide sheets, safe plain-text
  formula-like strings, and no cross-pharmacy data
- Product template round-trip and import: valid rows create products with
  toman ×10 prices, unit/reorder defaults, normalized digits/barcodes, and
  Persian/Latin headers accepted after trimming, reordering, yeh/kaf variants,
  and ZWNJ normalization; blank rows skipped
- Atomic import errors: per-row Persian errors with row numbers, at most 20
  errors plus truncation notice, duplicate barcodes in the file, existing
  pharmacy barcodes (including archived/concurrent conflict fallback), invalid
  prices/reorder/text lengths, and confirmation that failed files create
  nothing
- Import upload hardening: wrong extension, empty file, oversized file,
  corrupt/non-ZIP/non-workbook content, template mismatch, empty data rows,
  over-500 rows, too many ZIP entries, and excessive uncompressed ZIP size
- Roles, CSRF, and isolation: owner and manager access; employee gets alerts
  only and `403` on reports/exports/import/template; signed-out `401`;
  cross-origin state changes rejected; second pharmacy sees only its own data
  and cannot import into or export from another pharmacy

The 8 M6 tests (`tests/test_m6.py`) add:

- Suppliers: owner/manager create/edit/archive/restore, all-staff read access,
  employee write `403`, duplicate-name `409`, search/status filtering, phone
  normalization/validation, empty/unknown PATCH `422`, and cross-pharmacy
  `404` isolation
- Customers and loyalty: canonical mobile normalization and duplicate `409`,
  search/status filters, earn/redeem/adjustment ledger entries, newest-first
  order with actor name/role, over-redemption/cap/archived `409`, sign
  validation `422`, and isolation across pharmacies
- Marketplace listings: owner/manager lifecycle, browse visibility for
  employees and other pharmacies, own-listing isolation, search escaping and
  digit matching, price/quantity/date validation, `price_recorded_at`
  preservation on non-price edits and refresh on price edits, and close/reopen
- Marketplace inquiries: create/accept/decline/withdraw flow, own-listing,
  closed-listing, duplicate-pending, over-quantity, wrong-role transition, and
  resolved-inquiry errors, received/sent scopes, and isolation for uninvolved
  pharmacies
- Inventory analysis: reorder/shortage/recommended math (`max(shortage,
  recorded reduction)` capped at 1,000,000), expiry and dead-stock selection,
  data-quality counts, 4–5 Persian insights, deterministic mode/disclaimer,
  window validation `7/180` boundaries, role `403`/`401`, and isolation
- Integration keys and feeds: owner-only listing/creation/revocation, one-time
  secret and stored-hash/prefix checks, 10-active-key limit `409`, duplicate
  names, idempotent revoke, validation, cross-pharmacy `404`, feed alerts and
  analysis parity, `last_used_at`, `401` + `WWW-Authenticate` for
  missing/wrong-scheme/unknown/revoked keys, and feed isolation

The 10 M7 tests (`tests/test_hardening.py`) add:

- Failed logins per normalized mobile: the third attempt is `429` with Persian
  detail, `Retry-After`, `X-RateLimit-*`, and `Cache-Control: no-store`; a
  correct password is also rejected while locked out; hashed buckets contain no
  raw mobile; the same credentials work again once the fixed window passes
- Successful login resets the mobile failure counter
- Login requests per IP, including unknown mobile numbers
- Registration per IP returns `429` and creates no partial pharmacy/user
- Integration feed limits per API key (another key has its own bucket) and per
  IP before key lookup (invalid-token attempts spend the IP allowance, and a
  valid key is then throttled without updating `last_used_at`)
- `RATE_LIMIT_ENABLED=false` disables bucket writes for local diagnostics
- Oversized `Content-Length` returns `413` with the Persian message while
  body-less requests still work under the same cap
- `Permissions-Policy` is always present; HSTS appears only when
  `APP_ENV=production`
- `validate_production_settings` rejects insecure production origins and accepts
  HTTPS origins and development settings

The 2 static frontend tests (`tests/test_static_frontend.py`) cover optional
same-origin serving when `FRONTEND_DIST_DIR` is set: `/` and deep links return
`index.html`, `/assets` and root files are served, `/api/v1/health` still
reaches the API, unknown API paths return JSON `404`, path traversal outside the
build folder is rejected, and a missing `index.html` fails startup.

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
- M1 through M6 deliberately do not include password reset, SMS verification,
  or two-factor authentication. M2 adds owner-managed staff accounts but not
  ownership transfer, multiple owners, staff invitations, self-service profile
  editing, or an audit log. M3 adds the product catalog, M4 adds stock batches
  and movement history, M5 adds alerts, reports, Excel exports/template, and
  validated product import, M6 adds deterministic inventory analysis,
  suppliers, the loyalty ledger, the B2B marketplace, and read-only integration
  keys, and M7 adds production hardening: database-backed rate limits, request
  size caps, extra security headers, production configuration validation, and
  deployment documentation. Purchasing orders, supplier invoicing, demand
  forecasting, and an external LLM assistant are still future work. Excel
  import only creates new products from the standard template — it does not
  update, archive, or delete existing products and does not import batches or
  movements. Stock movements and loyalty ledger entries are append-only at the
  API level (no edit or delete routes) and the database enforces
  quantity/type/sign checks, though the application database role still owns the
  tables during local development.
- M6 integration keys are read-only (`alerts:read`, `analysis:read`), capped at
  10 active keys per pharmacy, hashed with SHA-256, and immediately revocable;
  M7 adds per-IP and per-key feed rate limits (120 requests per minute by
  default). Key creation is protected only by the owner session and normal
  request limits. Treat leaked keys as compromised and revoke them; key rotation
  prompts and scope-specific limits are future work.
- M6 inventory analysis is deterministic and rule-based. It does not call an
  LLM, forecast demand with statistics, or produce prescribing/treatment
  advice. Stock reductions are inferred only from negative count/adjustment
  movements, not sales (there is no sales ledger), so dead-stock/reduction
  signals are limited to recorded inventory writes.
- The M6 marketplace is a coordination board only: no payment, escrow,
  delivery, licensing verification, stock reservation, or automatic stock or
  loyalty updates. Prices are unverified seller-reported data. Listings and
  inquiries are never deleted; there is no admin moderation or abuse-reporting
  workflow yet.
- Report, export, supplier, customer, marketplace, and analysis queries return
  all matching rows without pagination or streaming, and movement reports are
  capped at 366 days; these features are intended for small-to-medium MVP data
  sizes. Add pagination, streaming workbooks, and further indexes before large
  data sets. Movement, ledger, and feed history use simple caps (up to 200 for
  movements/ledger listings) with no cursor pagination yet.
- Excel import is deliberately limited to `.xlsx` uploads up to 2 MiB, at most
  500 product rows, 500 ZIP entries, 20 MiB total uncompressed archive size,
  and 20 displayed error messages. It never evaluates workbook formulas or
  macros (`data_only=True`) and does not preserve workbook styling or images.
  `defusedxml` and the pre-parse ZIP checks reduce XML/archive parsing risk but
  do not make arbitrary file parsing risk-free; for untrusted public uploads,
  run validation in an isolated worker with additional malware scanning and
  rate limits.
- M7 rate limiting is fixed-window via PostgreSQL, which adds one upsert and
  commit per limited request. There is no WAF, CAPTCHA, distributed proxy-layer
  limiter, or alerting; expired bucket rows are cleaned opportunistically. The
  client IP is the direct peer address unless Uvicorn runs with
  `--proxy-headers` and a trusted `--forwarded-allow-ips` address behind a
  reverse proxy. `RATE_LIMIT_ENABLED=false` exists for local diagnostics and
  must never be used in production. Password reset, mobile ownership
  verification (SMS OTP), 2FA, and an admin audit log are still not built.
- Request body caps rely on `Content-Length`; chunked uploads without that
  header are not capped by the middleware (the Excel import route enforces a
  hard 2 MiB read limit). For untrusted public deployments, enforce request
  size limits at the reverse proxy too.
- Deployment automation (CI/CD, container images, database backup automation,
  monitoring/alerting, and log shipping) is not included; the release
  checklist, reverse-proxy examples, systemd unit, backup commands, and
  rollback procedure live in [`deployment.md`](deployment.md). Permissions are
  currently role-based per module; finer-grained permissions remain future work.
- Interactive API docs at `/docs` and `/openapi.json` are enabled in all
  environments and should be blocked or disabled at the reverse proxy (or
  behind network restrictions) in production; the example proxy config in
  [`deployment.md`](deployment.md) does not expose them.

## 11. Hardening and release (implemented in M7)

M7 is the final MVP milestone. It does not change API response shapes from M6;
it protects existing endpoints and documents production operation.

### Rate limiting

- Counters are stored in PostgreSQL (`rate_limit_buckets`) rather than process
  memory so multiple Uvicorn workers share limits and restarts do not reset
  them. Each scope uses a fixed window.
- Identifiers are hashed with SHA-256 before storage: bucket keys look like
  `login-mobile:<32 hex>` and never contain raw IP addresses, mobile numbers,
  or API key IDs. Raw values are not logged by the limiter.
- `app/core/rate_limit.py` performs one atomic
  `INSERT … ON CONFLICT DO UPDATE … RETURNING` per check. If the stored
  `expires_at` has passed, the same statement resets the window and count to
  `1`; otherwise it increments. It then commits and returns the decision.
- Exceeding a limit raises `RateLimitExceeded`; `main.py` converts it to `429`
  with the Persian message
  `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.`, plus
  `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, and
  `X-RateLimit-Reset` (Unix seconds). The response also receives
  `Cache-Control: no-store` from the middleware.
- Defaults (all environment-configurable):

  | Scope | Identifier | Default | Window | When counted |
  |---|---|---|---|---|
  | `register-ip` | client IP | 10 | 3600 s | Top of registration service, before any writes |
  | `login-ip` | client IP | 60 | 900 s | Start of login, every request |
  | `login-mobile` | normalized mobile | 10 | 900 s | Before password verification; cleared on success |
  | `integration-ip` | client IP | 120 | 60 s | Before parsing/looking up the Bearer token |
  | `integration-key` | API key row ID | 120 | 60 s | After key lookup, before `last_used_at` update |

- A successful login commits the session and clears the `login-mobile` bucket.
  Failed logins before the limit still return the generic `401`; requests after
  the limit return `429` before Argon2 runs, reducing CPU abuse. Unknown or
  inactive mobile numbers also consume the mobile bucket.
- `RATE_LIMIT_ENABLED=false` bypasses counting for local diagnostics or load
  tests; it must stay `true` in production.
- Cleanup of expired `rate_limit_buckets` rows runs opportunistically at most
  once every five minutes per process.

### Request and response hardening

- Middleware checks `Content-Length` against `MAX_REQUEST_BODY_BYTES` (default
  `4_000_000`) and returns `413` with `حجم درخواست بیش از حد مجاز است.` before
  routing. The Excel import endpoint keeps its own 2 MiB hard read cap.
- Every response carries `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`. In production,
  `Strict-Transport-Security: max-age=31536000` is added.
- `validate_production_settings` runs first in `create_app()`: when
  `APP_ENV=production`, every configured `ALLOWED_ORIGINS` entry must start
  with `https://`, otherwise startup fails with `RuntimeError`. An empty list is
  valid for same-origin deployments.
- Production setup, reverse-proxy examples, backups, and rollback are documented
  in [`deployment.md`](deployment.md). Pagination and streaming exports remain
  deferred; list endpoints keep their documented row limits and are intended for
  small-to-medium data sets.
