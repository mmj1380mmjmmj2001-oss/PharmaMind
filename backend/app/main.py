"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from app.api.auth import router as auth_router
from app.api.customers import router as customers_router
from app.api.health import router as health_router
from app.api.integrations import router as integrations_router
from app.api.intelligence import router as intelligence_router
from app.api.inventory import router as inventory_router
from app.api.marketplace import router as marketplace_router
from app.api.products import router as products_router
from app.api.reports import router as reports_router
from app.api.staff import router as staff_router
from app.api.suppliers import router as suppliers_router
from app.core.config import get_settings, validate_production_settings
from app.core.database import engine
from app.core.rate_limit import RATE_LIMIT_MESSAGE, RateLimitExceeded

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
MAX_REQUEST_BODY_MESSAGE = "حجم درخواست بیش از حد مجاز است."


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Release database connections when the API stops."""

    yield
    engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    validate_production_settings(settings)
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "AI-powered pharmacy management platform. "
            "Stable release includes secure pharmacy registration and sessions, "
            "staff accounts, role-based access control, a tenant-isolated product "
            "catalog, inventory batches with expiry tracking, receiving, counts, "
            "adjustments, append-only movement history, actionable alerts, "
            "inventory reports, Excel exports, validated Excel product import, "
            "deterministic inventory analysis, supplier management, a loyalty "
            "points ledger, a pharmacy-to-pharmacy B2B marketplace, revocable "
            "read-only integration keys, and database-backed rate limiting for "
            "login, registration, and external feeds."
        ),
        docs_url="/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    @application.exception_handler(RateLimitExceeded)
    async def rate_limit_handler(_: Request, exc: RateLimitExceeded) -> JSONResponse:
        return JSONResponse(
            status_code=429,
            content={"detail": RATE_LIMIT_MESSAGE},
            headers={
                "Retry-After": str(exc.retry_after_seconds),
                "X-RateLimit-Limit": str(exc.limit),
                "X-RateLimit-Remaining": "0",
                "X-RateLimit-Reset": str(int(exc.reset_at.timestamp())),
            },
        )

    def harden_response(request: Request, response: Response) -> Response:
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        if settings.app_env == "production":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        if request.url.path.startswith(settings.api_v1_prefix):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    @application.middleware("http")
    async def security_middleware(request: Request, call_next) -> Response:
        # Basic same-origin protection for state-changing cookie requests.
        if request.method in UNSAFE_METHODS:
            origin = request.headers.get("origin")
            if origin:
                request_origin = f"{request.url.scheme}://{request.url.netloc}"
                allowed_origins = settings.allowed_origin_set | {request_origin}
                if origin.rstrip("/") not in allowed_origins:
                    return harden_response(
                        request,
                        JSONResponse(
                            status_code=403,
                            content={"detail": "درخواست از مبدأ نامعتبر رد شد."},
                        ),
                    )

        content_length = request.headers.get("content-length")
        if content_length:
            try:
                body_length = int(content_length)
            except ValueError:
                body_length = 0
            if body_length > settings.max_request_body_bytes:
                return harden_response(
                    request,
                    JSONResponse(
                        status_code=413,
                        content={"detail": MAX_REQUEST_BODY_MESSAGE},
                    ),
                )

        response = await call_next(request)
        return harden_response(request, response)

    application.include_router(health_router, prefix=settings.api_v1_prefix)
    application.include_router(auth_router, prefix=settings.api_v1_prefix)
    application.include_router(staff_router, prefix=settings.api_v1_prefix)
    application.include_router(products_router, prefix=settings.api_v1_prefix)
    application.include_router(inventory_router, prefix=settings.api_v1_prefix)
    application.include_router(reports_router, prefix=settings.api_v1_prefix)
    application.include_router(suppliers_router, prefix=settings.api_v1_prefix)
    application.include_router(customers_router, prefix=settings.api_v1_prefix)
    application.include_router(marketplace_router, prefix=settings.api_v1_prefix)
    application.include_router(intelligence_router, prefix=settings.api_v1_prefix)
    application.include_router(integrations_router, prefix=settings.api_v1_prefix)

    if settings.frontend_dist_dir is not None:
        dist_dir = Path(settings.frontend_dist_dir).expanduser().resolve()
        index_file = dist_dir / "index.html"
        if not index_file.is_file():
            raise RuntimeError(
                "FRONTEND_DIST_DIR must point to a built frontend directory "
                "containing index.html (run `npm run build` in frontend first)."
            )

        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            application.mount(
                "/assets",
                StaticFiles(directory=assets_dir),
                name="frontend-assets",
            )

        @application.get("/{full_path:path}", include_in_schema=False)
        async def serve_frontend(full_path: str) -> Response:
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="مسیر مورد نظر پیدا نشد.")
            if full_path:
                candidate = (dist_dir / full_path).resolve()
                try:
                    candidate.relative_to(dist_dir)
                except ValueError as exc:
                    raise HTTPException(
                        status_code=404, detail="مسیر مورد نظر پیدا نشد."
                    ) from exc
                if candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_file)

    return application


app = create_app()
