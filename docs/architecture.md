# PharmaMind AI — Architecture

This document explains how the system is organized and why, using plain
language. It describes what exists after **M2** (staff accounts, roles, and
cross-pharmacy isolation) and the guardrails later milestones must follow.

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

| Role | Scope | Status after M2 |
|---|---|---|
| `super_admin` | Internal platform operator; `pharmacy_id` must be `NULL` | Enum reserved; secure operator provisioning not built yet |
| `owner` | Full access to their pharmacy | Created automatically by public registration; manages staff |
| `manager` | Day-to-day products, stock, imports, reports | Created by the owner through staff management; future module permissions to be added |
| `employee` | Search, view stock, permitted stock operations | Created by the owner through staff management; future module permissions to be added |
| `company_representative` | Future marketplace role | Reserved for a later phase |
| `distributor` | Future marketplace role | Reserved for a later phase |

A database check constraint enforces that `super_admin` has no pharmacy and
every other role belongs to exactly one pharmacy. Public registration ignores
any client-supplied `role` or `is_active`; it always creates an `owner` with
`is_active = true`.

Permissions are enforced on the backend. Hiding a button is never considered
security. FastAPI dependencies in `app/api/deps.py` provide `CurrentAuth`,
`require_roles(...)`, and `OwnerAuth` (added in M2).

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
- An expiry date is a calendar date, not a moment in time, so it will be stored
  as `DATE`.
- The API accepts and returns ISO dates. Users see Jalali dates through
  `Intl.DateTimeFormat('fa-IR-u-ca-persian')` and will use a Jalali date picker
  for entry. Conversion code stays in `frontend/src/lib/format.ts` and future
  date helpers.
- Input digits may be Persian or English; forms normalize them before sending
  or let the backend normalize them.

### Product and inventory data (planned)

```text
pharmacies ──< users
     │
     ├──< user_sessions
     │
     └──< products ──< inventory_batches ──< stock_movements
```

- `products`: names, barcode, generic name, packaging and unit, company, shelf
  location, default prices, reorder point, archived flag.
- `inventory_batches`: batch number, expiry date, current quantity, purchase
  cost, supplier name, received date.
- `stock_movements`: append-only history of every quantity change with type,
  amount, user, time, and note. Available stock is the sum of batch quantities;
  corrections are recorded as adjustments rather than silent edits.
- "Deleting" a product with history archives it, preserving reports and stock
  records.
- Suppliers become full records in Phase 2/3. The MVP stores the supplier name
  on each batch so purchasing history is not lost.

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

## 7. Frontend structure after M2

- `src/main.tsx` — wraps the app in `BrowserRouter` and `AuthProvider`.
- `src/App.tsx` — routes:
  - `/login` and `/register` are public-only; signed-in users are sent to `/`.
  - `/` is protected; signed-out visitors are sent to `/login`.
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
  and owner-only navigation links. Hiding links is convenience only; the API
  enforces permissions.
- `src/pages/DashboardPage.tsx` — protected workspace dashboard:
  - Real account details from the authenticated session
  - Live health/readiness status with retry
  - Owner call-to-action to manage users and permissions
  - Intentionally empty inventory statistics until real modules exist
  - Updated milestone roadmap (M2 done, M3 next)
- `src/pages/StaffPage.tsx` — owner-only staff management:
  - Real summary counts for users, managers, employees, and inactive accounts
  - Form to create a manager or employee with inline validation, confirm
    password, duplicate-mobile feedback, and accessible errors
  - Staff list with Persian role labels, formatted mobile numbers, Jalali
    membership dates, owner protection, role selector, and activate/deactivate
    actions with pending, success, and error states
  - Loading, retry, and empty states
- `src/lib/api.ts` — typed fetch client, includes cookies, supports `PATCH`,
  and converts server errors and network failures into Persian `ApiError`
  messages.
- `src/lib/app-info.ts` — shared application version displayed in the UI.
- `src/lib/format.ts` — Persian/Latin digit conversion, Iranian mobile
  normalization and display formatting, Jalali date formatting.
- `src/lib/labels.ts` — Persian role names.
- `src/components/` — reusable brand mark, auth visual frame, form field,
  password input, form alert, form notice, loading view, and workspace shell.

All layout uses logical CSS properties and RTL-native flex/grid. The Vazirmatn
font is bundled locally through `@fontsource-variable/vazirmatn`; the app does
not depend on an external font CDN.

## 8. Backend structure after M2

- `app/main.py` — creates the FastAPI app, registers health, auth, and staff
  routers, and applies origin checking and security headers.
- `app/core/config.py` — Pydantic settings loaded from environment and
  `backend/.env`: `DATABASE_URL`, `TEST_DATABASE_URL`, `APP_ENV`,
  `APP_VERSION`, session cookie settings, and `ALLOWED_ORIGINS`.
- `app/core/database.py` — SQLAlchemy engine, `SessionLocal`, `Base`, `get_db`.
- `app/core/security.py` — Argon2id password helpers, shared password policy
  validation, and session-token helpers.
- `app/core/phone.py` — Iranian mobile normalization.
- `app/models/` — `Pharmacy`, `User`, `UserRole`, `UserSession`.
- `app/schemas/auth.py` — `RegisterRequest`, `LoginRequest`, `UserOut`,
  `PharmacyOut`. `created_at` is always serialized in UTC.
- `app/schemas/staff.py` — `StaffCreateRequest` and `StaffUpdateRequest` with
  strict role and password validation.
- `app/services/auth_service.py` — registration, authentication, session
  resolution, revocation, and expected auth errors.
- `app/services/staff_service.py` — tenant-scoped listing, creation, and
  updates; role change and session revocation rules.
- `app/api/auth.py` — thin routes for register/login/logout/me and cookie
  helpers.
- `app/api/staff.py` — thin owner-only routes for `/staff`; converts expected
  service errors into clear Persian `403`, `404`, and `409` responses.
- `app/api/deps.py` — `CurrentAuth`, `require_roles(...)`, and `OwnerAuth`.
- `app/api/health.py` — `/api/v1/health` and `/api/v1/ready`.
- `alembic/` — migration environment using the same settings, and the existing
  M1 migration creating the three tables, indexes, foreign keys, and check
  constraints. M2 required no schema change.
- `tests/` — pytest suite. `conftest.py` forces tests onto
  `TEST_DATABASE_URL`, refuses any database name not ending in `_test`, applies
  migrations, and truncates tables before and after each test.

## 9. Automated tests after M2

The backend suite currently contains **38 passing tests**. The 29 M1 tests
cover health, phone normalization, registration, password hashing, login,
session expiry/revocation, CSRF origin checks, cache headers, and production
cookie flags. The 9 M2 staff tests add:

- Owner staff creation and listing returns safe user data, normalizes mobile
  numbers, hashes passwords, and returns `Cache-Control: no-store`
- Duplicate mobile registration is rejected across different pharmacies with
  `409` and does not create or move a user
- Staff creation/update validation rejects bad input, owner/super-admin roles,
  empty or null updates, and ignores privilege/tenant fields
- Managers and employees receive `403` on staff list, create, and update; no
  accounts or roles change
- The owner account cannot be demoted or deactivated through staff endpoints
- Role changes apply immediately to existing sessions; deactivation revokes all
  open sessions, blocks login, and reactivation still requires a fresh login
- Two pharmacies are isolated for staff listing, creation, and updates; targets
  in another pharmacy return `404` and request-body `pharmacy_id` is ignored
- Signed-out staff requests receive `401`
- Cross-origin staff creation is rejected and creates no rows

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
  log. Rate limiting and deployment automation are part of production hardening
  (M7). The staff page and API are owner-only today; finer-grained permissions
  for future product and inventory modules will be added with those modules.
- Interactive API docs at `/docs` are useful in development and should be
  restricted or disabled in the production configuration during hardening.
