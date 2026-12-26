# PharmaMind AI

AI-powered pharmacy management and pharmaceutical intelligence platform, designed
for pharmacies in Iran and built to support future international expansion.

The current milestone is **M2 — Staff accounts, roles, and cross-pharmacy
isolation**:

- Owner-only staff management page and API
- Pharmacy owners can create active `manager` and `employee` accounts
- Owners can list the real users of their own pharmacy, change roles, and
  activate or deactivate accounts
- Role changes take effect immediately; deactivation revokes all open
  sessions for that user in the same transaction
- Manager and employee accounts receive `403` on staff APIs and cannot open the
  staff workspace
- Cross-pharmacy isolation: owners cannot list or change another pharmacy's
  users, and new staff accounts always belong to the owner's own pharmacy
- Staff-created accounts are never allowed to become `owner` or `super_admin`,
  and the owner account cannot be changed through staff endpoints
- Responsive, Persian-first RTL workspace layout with Jalali membership dates
- Automated backend tests covering staff rules, permissions, session
  revocation, and two-pharmacy isolation

M2 builds on **M1** (pharmacy registration, Argon2id passwords, server-side
`HttpOnly` cookie sessions, protected login/logout) and the **M0 foundation**
(FastAPI, PostgreSQL, SQLAlchemy, Alembic, React + TypeScript + Vite, Tailwind
CSS, Vazirmatn).

M2 requires **no new database migration** because the M1 tables already contain
the user role, active flag, and pharmacy relationship. No inventory features
exist yet; they arrive in later milestones. No real patient data is used, and
there is no fake sample data in the interface.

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
│   │   │   ├── deps.py             Current-user dependency and role checks
│   │   │   └── health.py           Health and database readiness
│   │   ├── core/
│   │   │   ├── config.py           Settings from environment and .env
│   │   │   ├── database.py         SQLAlchemy engine and session factory
│   │   │   ├── phone.py            Iranian mobile normalization
│   │   │   └── security.py         Argon2id and session-token helpers
│   │   ├── models/                 SQLAlchemy tables
│   │   │   ├── pharmacy.py
│   │   │   ├── user.py
│   │   │   └── user_session.py
│   │   ├── schemas/
│   │   │   ├── auth.py             Auth request/response shapes
│   │   │   └── staff.py            Staff create/update request shapes
│   │   ├── services/
│   │   │   ├── auth_service.py     Authentication business rules
│   │   │   └── staff_service.py    Staff rules and tenant isolation
│   │   └── main.py                 App entry point and security headers
│   ├── alembic/
│   │   └── versions/de3aba9328f2_create_pharmacies_users_and_sessions.py
│   ├── tests/
│   │   ├── conftest.py             Test database safeguards and fixtures
│   │   ├── test_auth.py            Registration, login, sessions, CSRF
│   │   ├── test_staff.py           Staff roles, permissions, isolation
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
│       │   ├── format.ts           Persian digits, mobile, Jalali date
│       │   ├── labels.ts           Persian role labels
│       │   └── styles.ts           Shared form styles
│       ├── pages/
│       │   ├── LoginPage.tsx
│       │   ├── RegisterPage.tsx
│       │   ├── DashboardPage.tsx   Protected workspace dashboard
│       │   └── StaffPage.tsx       Owner-only staff management page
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

Key packages added in M1 (reused by M2):

- Backend: `argon2-cffi` 25.1.0
- Frontend: `react-router-dom` 7.18.8

M2 adds no new packages.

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

### Updating an existing earlier checkout to M2

The current machine has already done this. On another computer that previously
had M0 or M1, run from the project root:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
cd ..\frontend
npm install
```

M2 adds no new packages and no new migration beyond M1, but these commands
confirm the environment, dependencies, and database are current.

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

### Try registration, login, and staff management

1. Open <http://localhost:5173>. Because you are not signed in, the app sends
   you to the login page.
2. Choose **«ثبت‌نام داروخانه»** and create a pharmacy with its first owner.
   The owner is signed in automatically after successful registration.
3. The protected dashboard shows the pharmacy name, owner name, role, mobile
   number, and live API/database status. The owner sees a link to
   **«کاربران و دسترسی‌ها»**.
4. Open that page to see the owner account and create a manager or employee
   with a name, mobile number, role, and initial password.
5. Change a staff member's role from the row menu, or use **«غیرفعال‌سازی»** to
   block login and revoke all open sessions for that user. **«فعال‌سازی»**
   allows them to log in again with a fresh session.
6. Use **«خروج»** to end the owner session. The server revokes it, not just the
   browser.
7. Log in as the manager or employee with the mobile number and password you
   assigned. Their dashboard shows only their own real account details and no
   staff management link. Visiting `/staff` sends them back to `/`.

There are no pre-seeded accounts. Create your own local account through the
registration page. The interface intentionally shows `—` for inventory
statistics because no inventory data exists yet.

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

**M2 verification results:**

- Backend tests: **38 passed** (29 M1 tests plus 9 staff/M2 tests)
- Alembic: both development and test databases are at revision `de3aba9328f2`;
  no M2 migration was needed and both databases are clean of test rows
- Frontend lint: **clean**
- Frontend production build: **succeeded**
- Browser flow verified end to end: owner registration → owner dashboard link →
  staff page shows the real owner account → empty-form validation → manager and
  employee creation → duplicate mobile rejected → real summary counts update →
  role change manager ↔ employee → deactivation blocks login and revokes
  sessions → reactivation allows login again
- Non-owner checks: manager and employee see no staff navigation and `/staff`
  redirects them to `/`; staff API returns `403` for both roles and `401` when
  signed out
- Cross-pharmacy isolation verified by automated tests: listing, updating, and
  creating staff cannot cross pharmacy boundaries
- Cookie verified in the browser as `HttpOnly` and `SameSite=Lax`; passwords and
  hashes never appear in the UI or staff API responses
- Tested staff and dashboard layouts at desktop width and mobile widths (390 px
  and 320 px): RTL direction, no page-level horizontal overflow, and no
  JavaScript exceptions

The M1 authentication tests remain in the same 38-test suite.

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

A migration for the tables already exists at
`backend/alembic/versions/de3aba9328f2_create_pharmacies_users_and_sessions.py`.
M2 did not change the schema, so no new migration was generated.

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
- **M3 — Product catalog (next):** product add/edit/archive and search.
- **M4 — Inventory:** batches, expiry dates, stock receiving, counts,
  adjustments, and movement history.
- **M5 — Dashboard and alerts:** inventory value, low stock, near-expiry items.
- **M6 — Excel and reports:** validated import, export, and inventory reports.
- **M7 — Hardening and release:** security review, broader tests, deployment
  documentation.

Future phases cover AI-powered analytics, supplier management, the B2B
marketplace, customer loyalty, and authorized external integrations. Those
features are intentionally outside the MVP.
