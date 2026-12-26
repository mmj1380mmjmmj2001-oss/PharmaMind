# PharmaMind AI — Production Deployment Guide

This guide covers the M7 (`0.8.0`) stable release. It is written for a small
production deployment where one HTTPS reverse proxy serves the built React
frontend and forwards `/api/` to the FastAPI backend on the same server.

Useful references:

- Project overview and API details: [`../README.md`](../README.md)
- Architecture and security model: [`architecture.md`](architecture.md)

> The application does not bundle a separate production web server. Build the
> frontend with Vite and either set `FRONTEND_DIST_DIR` so FastAPI serves
> `frontend/dist` itself, or serve `frontend/dist` from the same HTTPS reverse
> proxy that forwards `/api/` to FastAPI. The included Windows trial installer
> uses `FRONTEND_DIST_DIR` with one local process.

## 1. Production checklist

Before going live, confirm every item:

- [ ] `APP_ENV=production` is set for the backend.
- [ ] `DATABASE_URL` points to the production database with a dedicated,
      non-superuser role and a strong password.
- [ ] `backend/.env` (or the process environment) is readable only by the
      service account; it is never committed to Git.
- [ ] `ALLOWED_ORIGINS` is empty (recommended, same-origin) or contains only
      real `https://` origins. The API refuses to start in production otherwise.
- [ ] All migrations are applied (`alembic upgrade head`) and
      `alembic current` shows head `0f7ac40346d1`.
- [ ] The frontend is built with `npm run build` from a clean `npm ci`.
- [ ] The reverse proxy has a valid TLS certificate and forwards
      `X-Forwarded-For` and `X-Forwarded-Proto`.
- [ ] Uvicorn runs with `--proxy-headers` and a trusted `--forwarded-allow-ips`
      address so per-IP rate limits see real client IPs.
- [ ] `GET /api/v1/health` and `GET /api/v1/ready` return `200` through the
      public HTTPS URL.
- [ ] A test login over HTTPS shows the `pm_session` cookie with `Secure`,
      `HttpOnly`, and `SameSite=Lax`.
- [ ] A backup and a restore drill have been completed.
- [ ] `pytest`, `npm run lint`, and `npm run build` passed on the release
      commit before deployment.

## 2. Environment variables

Set variables in the process environment or in `backend/.env`. Never commit
real values. `.env.example` documents the same names with safe placeholders.

| Variable | Production value / guidance |
|---|---|
| `APP_ENV` | `production` — enables `Secure` cookies, HSTS, and HTTPS-only origin validation |
| `APP_VERSION` | `0.8.0` (informational; keep in sync with `frontend/src/lib/app-info.ts`) |
| `DATABASE_URL` | `postgresql+psycopg://USER:PASSWORD@HOST:5432/DBNAME` for the production database |
| `TEST_DATABASE_URL` | Not needed in production; tests require a database whose name ends in `_test` |
| `SESSION_COOKIE_NAME` | `pm_session` (default) |
| `SESSION_TTL_HOURS` | `168` (7 days) by default; allowed range `1..720` |
| `ALLOWED_ORIGINS` | Empty for same-origin deployments, or comma-separated `https://` origins only |
| `FRONTEND_DIST_DIR` | Optional absolute path to built `frontend/dist`; when set, FastAPI serves the app on the same origin (leave static hosting to the proxy if this is empty) |
| `RATE_LIMIT_ENABLED` | `true` (never disable in production) |
| `RATE_LIMIT_LOGIN_PER_IP` | `60` requests per window (default) |
| `RATE_LIMIT_LOGIN_WINDOW_SECONDS` | `900` (15 minutes) |
| `RATE_LIMIT_FAILED_LOGINS_PER_MOBILE` | `10` failed attempts per window per normalized mobile |
| `RATE_LIMIT_REGISTER_PER_IP` | `10` per window |
| `RATE_LIMIT_REGISTER_WINDOW_SECONDS` | `3600` (1 hour) |
| `RATE_LIMIT_INTEGRATION_PER_IP` | `120` feed requests per window |
| `RATE_LIMIT_INTEGRATION_PER_KEY` | `120` feed requests per window per API key |
| `RATE_LIMIT_INTEGRATION_WINDOW_SECONDS` | `60` (1 minute) |
| `MAX_REQUEST_BODY_BYTES` | `4000000` (4 MB; must stay above the 2 MiB import file cap) |

`RATE_LIMIT_*` limits are shared by all Uvicorn workers because counters live
in PostgreSQL (`rate_limit_buckets`). If a production setup needs a WAF or
distributed limiter (for example at the proxy layer), it may be added in front
of the application without changing the API.

## 3. Database preparation

Create a dedicated database and role (run as a PostgreSQL administrator). Use a
strong unique password and do not reuse the local development password:

```sql
CREATE ROLE pharmamind_app LOGIN PASSWORD 'CHANGE_ME';
CREATE DATABASE pharmamind OWNER pharmamind_app ENCODING 'UTF8';
```

For a remote database, require TLS in `DATABASE_URL` or `psycopg` connection
options according to your PostgreSQL provider. Keep backups encrypted and
restrict who can read them.

Run migrations from the `backend` directory with the production environment
loaded:

```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic current
```

Expected head: `0f7ac40346d1`. Run migrations as a release step before starting
the new application version. The API does not create tables at runtime.

### Backups and restore drills

Take a backup before every release and on a daily schedule, then copy backups
off the server:

`pg_dump` and `pg_restore` expect a plain `postgresql://` URL, not SQLAlchemy's
`postgresql+psycopg://` form. Keep the real URLs in the process environment or
enter them interactively; remove `+psycopg` when reusing `DATABASE_URL`:

```powershell
# Example: $env:PG_DUMP_URL = "postgresql://USER:PASSWORD@HOST:5432/DBNAME"
pg_dump --format=custom --file="C:\backups\pharmamind-$(Get-Date -Format yyyyMMdd-HHmm).dump" $env:PG_DUMP_URL
```

Restore into an empty test database and run a smoke check before relying on a
backup:

```powershell
pg_restore --clean --if-exists --no-owner --dbname $env:RESTORE_DATABASE_URL "C:\backups\pharmamind-YYYYMMDD-HHmm.dump"
```

Do not store `.env`, TLS private keys, or API key plaintext in the same folder
as database backups.

## 4. Backend process

Use a dedicated Python 3.12 virtual environment and install pinned packages:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Start Uvicorn bound to localhost so only the reverse proxy is public. On Linux
or Windows, adjust `--workers` to the available CPU cores (two is a reasonable
starting point):

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2 --proxy-headers --forwarded-allow-ips="127.0.0.1"
```

Important:

- `--proxy-headers --forwarded-allow-ips="127.0.0.1"` trusts forwarding headers
  only from the local reverse proxy. Change the trusted address if the proxy
  runs elsewhere. Without this, every client appears to come from `127.0.0.1`
  and shares one per-IP rate-limit bucket.
- Keep the Uvicorn process supervised so it restarts after crashes and server
  reboots. On Linux use a `systemd` unit; on Windows use NSSM, WinSW, or Task
  Scheduler with a dedicated service account.
- Example `systemd` unit (paths and user are examples):

  ```ini
  [Unit]
  Description=PharmaMind AI API
  After=network.target postgresql.service

  [Service]
  User=pharmamind
  WorkingDirectory=/srv/pharmamind/backend
  EnvironmentFile=/srv/pharmamind/backend/.env
  ExecStart=/srv/pharmamind/backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2 --proxy-headers --forwarded-allow-ips=127.0.0.1
  Restart=on-failure
  RestartSec=3

  [Install]
  WantedBy=multi-user.target
  ```

- Do not run Uvicorn with `--reload` in production.
- Keep `APP_ENV=production`; startup fails fast if `ALLOWED_ORIGINS` contains a
  non-`https://` origin.
- Uvicorn access logs include request status codes, which helps monitor `429`
  and `5xx` responses. Do not log request bodies, cookies, or `Authorization`
  headers.

## 5. Frontend build and same-origin reverse proxy

Build the static frontend on the deployment machine or in CI:

```powershell
cd frontend
npm ci
npm run lint
npm run build
```

The output is in `frontend/dist/`. There are two same-origin options:

- **FastAPI serves the build:** set `FRONTEND_DIST_DIR` to the absolute path of
  `frontend/dist` and proxy all paths (including `/`) to
  `http://127.0.0.1:8000`. FastAPI serves `index.html`, `/assets`, and SPA
  deep-link fallbacks, while unknown `/api/...` paths still return JSON `404`.
- **The proxy serves static files:** leave `FRONTEND_DIST_DIR` empty and serve
  `frontend/dist` as static files while forwarding `/api/` to
  `http://127.0.0.1:8000`.

Because the app uses client-side routes such as `/intelligence`, `/marketplace`,
and `/reports`, the web server (or FastAPI's fallback) must return
`index.html` for non-file paths.

### Caddy example (automatic HTTPS)

```caddyfile
pharmacy.example {
    root * /srv/pharmamind/frontend/dist
    encode zstd gzip

    handle /api/* {
        reverse_proxy 127.0.0.1:8000
    }

    handle {
        try_files {path} /index.html
        file_server
    }
}
```

Caddy sets `X-Forwarded-For` and `X-Forwarded-Proto` automatically. Still start
Uvicorn with `--proxy-headers --forwarded-allow-ips=127.0.0.1`.

### Nginx example (TLS certificate paths are placeholders)

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name pharmacy.example;

    ssl_certificate     /etc/ssl/pharmacy/fullchain.pem;
    ssl_certificate_key /etc/ssl/pharmacy/privkey.pem;

    root /srv/pharmamind/frontend/dist;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 4m;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}

server {
    listen 80;
    server_name pharmacy.example;
    return 301 https://$host$request_uri;
}
```

Notes:

- The FastAPI interactive docs at `/docs` are not proxied by this example. If
  you need them in production, expose them deliberately (or leave them behind
  the proxy only for trusted addresses).
- Keep `client_max_body_size` at or above `MAX_REQUEST_BODY_BYTES` so the proxy
  does not reject imports earlier than the API with an HTML error page.
- Set secure static caching for hashed assets under `/assets/`; keep
  `index.html` short-lived so new deploys take effect immediately.
- If you use a different domain for the API, set `VITE_API_BASE_URL` at build
  time and add the frontend HTTPS origin to `ALLOWED_ORIGINS`. Same-origin is
  simpler and is what the release was verified against.

## 6. Health checks and smoke tests

After starting the backend behind the proxy, verify:

```powershell
curl https://pharmacy.example/api/v1/health
curl https://pharmacy.example/api/v1/ready
```

Expected responses:

```json
{"status":"ok","service":"PharmaMind AI","version":"0.8.0"}
{"status":"ok","database":"ok"}
```

`/health` is a liveness check; `/ready` checks PostgreSQL connectivity and
returns `503` when the database is unavailable. Configure the load balancer or
uptime monitor to use `/api/v1/ready` for readiness and `/api/v1/health` for
liveness.

Manual smoke checks after each deploy:

1. Open `https://pharmacy.example/register`, create a test pharmacy, and verify
   you land on the dashboard showing version `0.8.0` with all roadmap steps
   marked done.
2. Log out and log in again. Confirm the login response sets `pm_session` with
   `Secure`, `HttpOnly`, and `SameSite=Lax`.
3. Open `/intelligence` and `/marketplace` and confirm they load real data (or
   real empty states), with no browser console errors.
4. Send wrong passwords for one mobile number up to the configured limit (10
   by default) and confirm the next attempt returns `429` with `Retry-After`.
   On a separate test account, one wrong password followed by the correct one
   succeeds, showing that a successful login clears the failed-attempt counter.
5. Confirm `GET /api/v1/health` includes `Permissions-Policy` and
   `Strict-Transport-Security`, and `/api/v1` responses include
   `Cache-Control: no-store`.

## 7. Release, upgrade, and rollback procedure

### Release

1. Run locally or in CI against a test database:
   `pytest`, `npm run lint`, and `npm run build`.
2. Confirm migrations are at head and `alembic check` reports no pending
   operations.
3. Take and verify a database backup.
4. Deploy the new commit and install dependencies (`pip install -r
   requirements.txt`, `npm ci`, `npm run build`).
5. Apply migrations: `alembic upgrade head`.
6. Restart the backend service; reload the proxy if static configuration
   changed.
7. Run the smoke checks above.

### Rollback

1. Stop or drain traffic to the backend.
2. Redeploy the previous application commit and rebuild the frontend.
3. Restore the pre-release database backup if the failed release changed data
   or if the schema must be rolled back. For the M7 migration only,
   `alembic downgrade f61989758ae9` drops the rate-limit table; this is safe
   only when rolling back to M6 code and should still be preceded by a backup.
4. Restart the backend and repeat smoke checks.

## 8. Known limitations after M7

These are intentional boundaries of the stable MVP, not hidden behavior:

- Rate limiting is fixed-window per API process cluster via PostgreSQL. There
  is no WAF, captcha, or email/SMS alerting.
- Password reset, SMS mobile-ownership verification, 2FA, and an admin audit
  log are not included.
- List endpoints and exports return all matching rows (movement and loyalty
  history have request `limit` caps up to 200); pagination and streaming
  workbooks are deferred until data sets grow.
- The marketplace is coordination only: no payment, escrow, delivery,
  licensing verification, stock reservation, or automatic stock/loyalty
  changes.
- Inventory analysis is deterministic and rule-based; no external LLM is
  called, and no patient diagnosis, prescribing, or treatment advice is
  produced.
- PostgreSQL backup automation, monitoring/alerting, and log shipping are
  deployment responsibilities; only `/health` and `/ready` endpoints are
  provided.
