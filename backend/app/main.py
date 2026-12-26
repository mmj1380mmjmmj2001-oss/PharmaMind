"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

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
from app.core.config import get_settings
from app.core.database import engine

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Release database connections when the API stops."""

    yield
    engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "AI-powered pharmacy management platform. "
            "M6 includes pharmacy registration, secure sessions, staff accounts, "
            "role-based access control, a tenant-isolated product catalog, "
            "inventory batches with expiry tracking, receiving, counts, "
            "adjustments, append-only movement history, actionable alerts, "
            "inventory reports, Excel exports, validated Excel product import, "
            "supplier management, a loyalty points ledger, a pharmacy-to-pharmacy "
            "B2B marketplace, deterministic inventory analysis, and revocable "
            "read-only integration keys."
        ),
        docs_url="/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    @application.middleware("http")
    async def security_middleware(request: Request, call_next) -> Response:
        # Basic same-origin protection for state-changing cookie requests.
        if request.method in UNSAFE_METHODS:
            origin = request.headers.get("origin")
            if origin:
                request_origin = f"{request.url.scheme}://{request.url.netloc}"
                allowed_origins = settings.allowed_origin_set | {request_origin}
                if origin.rstrip("/") not in allowed_origins:
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "درخواست از مبدأ نامعتبر رد شد."},
                    )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path.startswith(settings.api_v1_prefix):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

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
    return application


app = create_app()
