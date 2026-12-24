# PharmaMind AI

AI-powered pharmacy management and pharmaceutical intelligence platform, designed
for pharmacies in Iran and built to support future international expansion.

The current milestone is **M0 — Setup and skeleton**:

- FastAPI backend with `/api/v1/health` and `/api/v1/ready` endpoints
- PostgreSQL connection checked by an automated test
- React + TypeScript + Vite frontend with Tailwind CSS
- Persian-first, RTL, responsive dashboard shell with the Vazirmatn font
- Alembic migration setup
- Automated backend tests
- Local development secrets kept out of Git

No real patient data is used. No inventory features exist yet; they arrive in
the next milestones.

For a beginner-friendly explanation of the design, read
[`docs/architecture.md`](docs/architecture.md).

## Project structure

```text
.
├── backend/                 FastAPI application and tests
│   ├── app/
│   │   ├── api/             HTTP routes (keep these thin)
│   │   ├── core/            Settings and database connection
│   │   └── main.py          Application entry point
│   ├── alembic/             Database migrations
│   ├── tests/               Automated tests
│   ├── .env.example         Template for local configuration
│   ├── alembic.ini
│   ├── requirements.txt
│   └── requirements-dev.txt
├── frontend/                React + TypeScript + Vite interface
│   └── src/
│       ├── lib/api.ts       Typed API helper
│       ├── App.tsx          M0 RTL dashboard shell
│       └── index.css        Tailwind CSS and RTL base styles
├── docs/architecture.md     Architecture and design decisions
├── .editorconfig
├── .gitignore
└── README.md
```

## Tools used in M0

| Tool | Version on the current machine | Purpose |
|---|---|---|
| Git | 2.56.1 | Save and track code changes |
| Node.js + npm | Node 26.15.1, npm 11.21.3 | Run the React frontend |
| Python | 3.12.16 (installed with `uv`) | Run the FastAPI backend |
| PostgreSQL | 16.16 | Store application data |
| `uv` | 0.14.0 | Manage the Python version and packages |

On a different Windows 10 computer, install Git, Node.js LTS, Python 3.12, and
PostgreSQL 16 first. `uv` is optional but useful when the official Python
installer download is slow.

## First-time setup on a new computer

These steps are only needed when setting up the project from scratch. The
current machine already has the virtual environment, dependencies, databases,
and `.env` files configured.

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

## Run the application in development

Open **two PowerShell windows** and keep both running.

### Window 1 — backend API

```powershell
cd "C:\Users\Server\Documents\Default Project\backend"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Open these addresses to verify it works:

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

Open <http://localhost:5173> in a browser. The dashboard calls the backend
through Vite's `/api` proxy and shows whether the API and database are connected.

If the page says a service is disconnected, make sure the backend window is
still running and PostgreSQL is started.

## Run the checks

Backend tests (run from `backend`):

```powershell
.\.venv\Scripts\python.exe -m pytest
```

The tests use `TEST_DATABASE_URL` from `.env` and refuse to run unless the
test database name ends in `_test`.

Frontend checks (run from `frontend`):

```powershell
npm run lint
npm run build
```

M0 check results: **3 backend tests passed**, frontend lint passed with no
warnings, frontend production build succeeded, and both endpoints were verified
through the Vite proxy.

## Local secrets and database accounts

- The application connects as `pharmamind_app`, a non-admin role that cannot
  create databases or roles.
- The app database password is stored only in `backend/.env`, which is ignored
  by Git.
- The local PostgreSQL administrator password is stored outside the project at
  `%USERPROFILE%\.pharmamind\postgres_admin_password.txt`.
- Never paste secrets into Git, chat messages, screenshots, or documentation.

## Migrations

Whenever database models are added or changed in later milestones, create a
migration from `backend`:

```powershell
.\.venv\Scripts\python.exe -m alembic revision --autogenerate -m "describe the change"
.\.venv\Scripts\python.exe -m alembic upgrade head
```

Review every generated migration before applying it.

## Roadmap

- **M0 — Setup and skeleton (done):** tools, project structure, database
  connection, health checks, RTL Persian shell.
- **M1 — Registration and login:** pharmacy registration, secure cookie
  sessions, login/logout, roles foundation.
- **M2 — Staff and permissions:** owner creates manager/employee accounts,
  permission checks, cross-pharmacy isolation tests.
- **M3 — Product catalog:** product add/edit/archive and search.
- **M4 — Inventory:** batches, expiry dates, stock receiving, counts,
  adjustments, and movement history.
- **M5 — Dashboard and alerts:** inventory value, low stock, near-expiry items.
- **M6 — Excel and reports:** validated import, export, and inventory reports.
- **M7 — Hardening and release:** security review, broader tests, deployment
  documentation.

Future phases cover AI-powered analytics, supplier management, the B2B
marketplace, customer loyalty, and authorized external integrations. Those
features are intentionally outside the MVP.
