# PharmaMind AI — Architecture

This document explains how the system is organized and why, using plain
language. It describes what exists after **M1** (registration and secure login)
and the guardrails later milestones must follow.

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

| Role | Scope | Status after M1 |
|---|---|---|
| `super_admin` | Internal platform operator; `pharmacy_id` must be `NULL` | Enum reserved; secure operator provisioning not built yet |
| `owner` | Full access to their pharmacy | Created automatically by public registration |
| `manager` | Day-to-day products, stock, imports, reports | Enum reserved; accounts arrive in M2 |
| `employee` | Search, view stock, permitted stock operations | Enum reserved; accounts arrive in M2 |
| `company_representative` | Future marketplace role | Reserved for a later phase |
| `distributor` | Future marketplace role | Reserved for a later phase |

A database check constraint enforces that `super_admin` has no pharmacy and
every other role belongs to exactly one pharmacy. Public registration ignores
any client-supplied `role` or `is_active`; it always creates an `owner` with
`is_active = true`.

Permissions are enforced on the backend. Hiding a button is never considered
security. FastAPI dependencies in `app/api/deps.py` provide `CurrentAuth` and a
`require_roles(...)` helper for later role-restricted endpoints.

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

## 7. Frontend structure after M1

- `src/main.tsx` — wraps the app in `BrowserRouter` and `AuthProvider`.
- `src/App.tsx` — routes:
  - `/login` and `/register` are public-only; signed-in users are sent to `/`.
  - `/` is protected; signed-out visitors are sent to `/login`.
  - unknown paths redirect to `/`.
- `src/auth/AuthProvider.tsx` — loads `/auth/me` on startup, exposes `login`,
  `register`, `logout`, and holds the current user in memory only.
- `src/auth/RouteGuards.tsx` — `RequireAuth` and `PublicOnly` guards plus a
  loading screen while the session is checked.
- `src/pages/LoginPage.tsx` — mobile + password form with client validation,
  password visibility toggle, Persian error messages, and generic server error
  display.
- `src/pages/RegisterPage.tsx` — pharmacy, optional license, owner, mobile,
  password, and confirmation fields with accessible inline errors and focus on
  the first invalid field.
- `src/pages/DashboardPage.tsx` — protected M1 dashboard:
  - RTL responsive sidebar/mobile navigation shell
  - Real account details from the authenticated session
  - Live health/readiness status with retry
  - Logout button with server revocation and error handling
  - Intentionally empty inventory statistics until real modules exist
  - Updated milestone roadmap
- `src/lib/api.ts` — typed fetch client, includes cookies, converts server
  errors and network failures into Persian `ApiError` messages.
- `src/lib/format.ts` — Persian/Latin digit conversion, Iranian mobile
  normalization and display formatting, Jalali date formatting.
- `src/lib/labels.ts` — Persian role names.
- `src/components/` — reusable brand mark, auth visual frame, form field,
  password input, form alert, and loading view.

All layout uses logical CSS properties and RTL-native flex/grid. The Vazirmatn
font is bundled locally through `@fontsource-variable/vazirmatn`; the app does
not depend on an external font CDN.

## 8. Backend structure after M1

- `app/main.py` — creates the FastAPI app, registers health and auth routers,
  and applies origin checking and security headers.
- `app/core/config.py` — Pydantic settings loaded from environment and
  `backend/.env`: `DATABASE_URL`, `TEST_DATABASE_URL`, `APP_ENV`,
  `APP_VERSION`, session cookie settings, and `ALLOWED_ORIGINS`.
- `app/core/database.py` — SQLAlchemy engine, `SessionLocal`, `Base`, `get_db`.
- `app/core/security.py` — Argon2id password helpers and session-token helpers.
- `app/core/phone.py` — Iranian mobile normalization.
- `app/models/` — `Pharmacy`, `User`, `UserRole`, `UserSession`.
- `app/schemas/auth.py` — `RegisterRequest`, `LoginRequest`, `UserOut`,
  `PharmacyOut`.
- `app/services/auth_service.py` — registration, authentication, session
  resolution, revocation, and expected auth errors.
- `app/api/auth.py` — thin routes for register/login/logout/me and cookie
  helpers.
- `app/api/deps.py` — `CurrentAuth` dependency and `require_roles(...)`.
- `app/api/health.py` — `/api/v1/health` and `/api/v1/ready`.
- `alembic/` — migration environment using the same settings, and the M1
  migration creating the three tables, indexes, foreign keys, and check
  constraints.
- `tests/` — pytest suite. `conftest.py` forces tests onto
  `TEST_DATABASE_URL`, refuses any database name not ending in `_test`, applies
  migrations, and truncates tables before and after each test.

## 9. Automated tests after M1

The backend suite currently contains **29 passing tests**:

- Health endpoint response, readiness database check, security headers
- Iranian mobile normalization: Persian/Arabic digits, spaces, `+98`, `0098`,
  `98`, and bare `9...` forms; rejection of invalid inputs
- Registration creates pharmacy, owner, hashed password, and hashed session
  token; cookie flags verified
- Duplicate mobile registration in another format returns `409` without
  creating extra rows
- Weak/short passwords and invalid mobiles are rejected
- Privilege-escalation fields (`role`, `is_active`) are ignored
- `/auth/me` requires a session
- Logout revokes the server-side session even if the old cookie is replayed
- Wrong password and unknown mobile return the same `401` message
- Login accepts normalized `+98` input and updates `last_login_at`
- Expired sessions are rejected
- Inactive users cannot use existing sessions or log in
- Cross-origin state-changing requests are rejected; allowed origins succeed
- Auth API responses are marked `Cache-Control: no-store`
- Production settings require `Secure` cookies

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
- M1 deliberately does not include staff management, password reset, SMS
  verification, rate limiting, or production deployment automation. M2 adds
  staff accounts and permissions; M7 covers hardening and deployment.
- Interactive API docs at `/docs` are useful in development and should be
  restricted or disabled in the production configuration during hardening.
