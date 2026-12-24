# PharmaMind AI — Architecture

This document explains how the system is organized and why, using plain
language. It describes M0 (what exists now) and the guardrails that later
milestones must follow.

## 1. The big picture

```text
┌──────────────────────────────────────────────────────────┐
│ Browser                                                  │
│ React + TypeScript + Tailwind CSS                       │
│ Persian-first, RTL, Vazirmatn font                      │
└───────────────────────────┬──────────────────────────────┘
                            │ JSON over HTTP under /api/v1
                            ▼
┌──────────────────────────────────────────────────────────┐
│ Backend API — FastAPI                                    │
│                                                          │
│  api/       receive requests, validate input, send JSON  │
│  services/  business rules and permission checks         │
│  models/    SQLAlchemy table definitions                 │
│  schemas/   Pydantic request/response shapes             │
└───────────────────────────┬──────────────────────────────┘
                            │ SQL through SQLAlchemy
                            ▼
┌──────────────────────────────────────────────────────────┐
│ PostgreSQL                                               │
│  pharmamind       development data                       │
│  pharmamind_test  automated tests only                   │
└──────────────────────────────────────────────────────────┘
```

In development, Vite runs the frontend on port `5173` and forwards `/api`
requests to FastAPI on port `8000`. The browser therefore sees one origin, and
secure cookies work without CORS workarounds. In production, the built frontend
and the API should also be served from one HTTPS domain.

## 2. What each part does

| Part | Simple explanation | Rule for contributors |
|---|---|---|
| Frontend | What staff see and click | UI concerns only; never trust client-side permission checks |
| API routes | Reception desk for requests | Keep thin; no complex business rules here |
| Services | Business rules and decisions | Receive the current user and pharmacy; enforce permissions |
| Models | Structure of stored data | No HTTP or UI logic |
| Schemas | Shape and validation of API data | Never return password hashes or internal secrets |
| Database | Permanent shared storage | All structure changes go through Alembic migrations |

## 3. Multi-tenancy and security

A **tenant** is one pharmacy. The platform uses a shared database with strict
separation: every pharmacy-owned table will contain a `pharmacy_id` column.

Rules:

1. `pharmacy_id` comes from the authenticated session, never from a request
   body or query parameter for normal pharmacy users.
2. Every read and write is filtered by the session's `pharmacy_id`.
3. Accessing another pharmacy's record returns `404 Not Found`, so attackers
   cannot discover whether the record exists.
4. Tenant-owned tables use indexed `pharmacy_id` columns and composite database
   constraints where practical.
5. Tests in M2 and later must create two pharmacies and prove they cannot read
   or modify each other's users, products, inventory, or reports.

### Authentication plan (M1)

- Users log in with an Iranian mobile number and password.
- Passwords are hashed with Argon2id. Plain-text passwords are never stored.
- After login, the server creates a random session token. Only a hash of that
  token is stored in the `user_sessions` table.
- The raw token goes to the browser in a cookie marked `HttpOnly`,
  `SameSite=Lax`, and `Secure` in production. JavaScript cannot read it.
- Logout and "disable user" immediately invalidate sessions.
- Login errors do not reveal whether the mobile number or the password was
  wrong.
- State-changing requests rely on same-site cookies plus an origin check; this
  is simpler and safer for the MVP than storing tokens in `localStorage`.

### Roles in the MVP

| Role | Scope |
|---|---|
| Super Admin | Internal platform operator, created by a secure command, not public signup |
| Pharmacy Owner | Full access to their pharmacy, including staff and settings |
| Pharmacy Manager | Day-to-day products, stock, imports, and reports |
| Pharmacy Employee | Search, view stock, and permitted stock operations |

`company_representative` and `distributor` roles belong to Phase 3. The data
model will reserve their names, but no marketplace endpoints exist in the MVP.

A detailed permission matrix will be implemented and tested in M1/M2. Hiding a
button is never considered security; the backend always enforces the rule.

## 4. Data conventions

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
- The API accepts and returns ISO dates. Users see Jalali dates through
  `Intl.DateTimeFormat('fa-IR-u-ca-persian')` and a Jalali date picker for
  entry. Conversion code stays in one frontend helper module.
- Input digits may be Persian or English; forms normalize them before sending.

### Product and inventory data (planned)

```text
pharmacies ──< users
     │
     ├──< user_sessions
     │
     └──< products ──< inventory_batches ──< stock_movements
```

- `products`: names, barcode, generic name, packaging and unit, company,
  shelf location, default prices, reorder point, archived flag.
- `inventory_batches`: batch number, expiry date, current quantity, purchase
  cost, supplier name, received date.
- `stock_movements`: append-only history of every quantity change with type,
  amount, user, time, and note. Available stock is the sum of batch quantities;
  corrections are recorded as adjustments rather than silent edits.
- "Deleting" a product with history archives it, preserving reports and stock
  records.

Suppliers become full records in Phase 2/3. The MVP stores the supplier name on
each batch so purchasing history is not lost.

## 5. AI guardrails (future phases)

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

## 6. Frontend structure

M0 provides:

- `src/App.tsx` — responsive RTL dashboard shell and live API status check.
- `src/lib/api.ts` — typed HTTP helper with credentials enabled.
- `src/index.css` — Tailwind v4 import, Vazirmatn font, RTL base styles.
- `src/main.tsx` — React entry point and local font import.

Later milestones add `pages/`, `components/`, `layouts/`, `lib/dates.ts`, and
`lib/money.ts`. Layout uses logical CSS properties and RTL-native flex/grid so
the whole interface reads correctly from right to left. The Vazirmatn font is
bundled locally through `@fontsource-variable/vazirmatn`; the app does not
depend on an external font CDN.

## 7. Backend structure

M0 provides:

- `app/main.py` — creates the FastAPI application and adds basic security
  response headers.
- `app/core/config.py` — loads settings from `backend/.env`.
- `app/core/database.py` — SQLAlchemy engine, session factory, and model base.
- `app/api/health.py` — `/api/v1/health` and `/api/v1/ready`.
- `alembic/` — migration environment configured to use the same settings.
- `tests/` — pytest suite using the separate `pharmamind_test` database.

M1 adds `models/`, `schemas/`, `services/`, and new routers. Routes stay thin;
services own the rules and enforce tenant isolation.

## 8. Local security posture

- The app database role `pharmamind_app` is not a superuser and cannot create
  databases or roles.
- The development database password is kept in `backend/.env` and ignored by
  Git. The PostgreSQL administrator password is stored outside the project under
  `%USERPROFILE%\.pharmamind\`.
- `backend/.env.example` contains placeholders only.
- The local PostgreSQL service listens on localhost for development. Production
  deployment must use HTTPS, `Secure` cookies, strong secrets, and restricted
  network access.
