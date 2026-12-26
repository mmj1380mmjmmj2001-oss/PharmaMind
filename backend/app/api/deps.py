"""Shared FastAPI dependencies for authentication and role checks."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.models import IntegrationApiKey, UserRole
from app.services import integration_service
from app.services.auth_service import AuthContext, resolve_session


def get_current_auth(
    request: Request,
    db: Session = Depends(get_db),
) -> AuthContext:
    """Resolve the signed-in user from the HttpOnly session cookie."""

    settings = get_settings()
    raw_token = request.cookies.get(settings.session_cookie_name)
    auth = resolve_session(db, raw_token)
    if auth is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست شما معتبر نیست یا منقضی شده است. لطفاً دوباره وارد شوید.",
        )
    return auth


CurrentAuth = Annotated[AuthContext, Depends(get_current_auth)]


def require_roles(*allowed_roles: UserRole) -> Callable[[AuthContext], AuthContext]:
    """Build a dependency that allows only the listed roles.

    Usage:
        OwnerAuth = Annotated[AuthContext, Depends(require_roles(UserRole.OWNER))]
    """

    def role_checker(auth: CurrentAuth) -> AuthContext:
        if auth.user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="شما به این بخش دسترسی ندارید.",
            )
        return auth

    return role_checker


OwnerAuth = Annotated[AuthContext, Depends(require_roles(UserRole.OWNER))]
ProductViewerAuth = Annotated[
    AuthContext,
    Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.EMPLOYEE)),
]
ProductEditorAuth = Annotated[
    AuthContext, Depends(require_roles(UserRole.OWNER, UserRole.MANAGER))
]
# All pharmacy staff can view stock and perform audited stock operations.
InventoryAuth = ProductViewerAuth
# Reports, Excel exports, and validated product import are owner/manager only.
ReportAuth = Annotated[
    AuthContext, Depends(require_roles(UserRole.OWNER, UserRole.MANAGER))
]


def get_integration_auth(
    request: Request,
    authorization: Annotated[str | None, Header()] = None,
    db: Session = Depends(get_db),
) -> IntegrationApiKey:
    """Resolve an external integration key from `Authorization: Bearer`."""

    client_ip = request.client.host if request.client else "unknown"
    try:
        return integration_service.authenticate_api_key(db, authorization, client_ip)
    except integration_service.InvalidApiKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="کلید اتصال معتبر نیست یا لغو شده است.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


# External feeds authenticate with a revocable read-only Bearer API key.
IntegrationAuth = Annotated[IntegrationApiKey, Depends(get_integration_auth)]
