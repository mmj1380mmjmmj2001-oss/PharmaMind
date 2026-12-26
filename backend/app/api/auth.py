"""Authentication endpoints: register, login, logout, and current user."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentAuth
from app.core.config import get_settings
from app.core.database import get_db
from app.schemas.auth import LoginRequest, RegisterRequest, UserOut
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str:
    """Return the peer address used for rate limiting.

    Uvicorn's --proxy-headers option maps trusted reverse-proxy addresses to
    this value; the application never trusts raw X-Forwarded-For headers.
    """

    return request.client.host if request.client else "unknown"


def _set_session_cookie(response: Response, raw_token: str) -> None:
    """Attach the HttpOnly session cookie to a response."""

    settings = get_settings()
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        max_age=settings.session_ttl_hours * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    """Ask the browser to remove the session cookie."""

    settings = get_settings()
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )


@router.post(
    "/register",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register a pharmacy and its owner",
)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserOut:
    try:
        user, raw_token = auth_service.register_pharmacy(db, payload, _client_ip(request))
    except auth_service.MobileAlreadyRegisteredError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این شماره موبایل قبلاً ثبت شده است. اگر حساب دارید، وارد شوید.",
        ) from exc

    _set_session_cookie(response, raw_token)
    return UserOut.model_validate(user)


@router.post("/login", response_model=UserOut, summary="Log in with mobile number and password")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserOut:
    try:
        user, raw_token = auth_service.authenticate_user(db, payload, _client_ip(request))
    except auth_service.InvalidCredentialsError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="شماره موبایل یا رمز عبور نادرست است.",
        ) from exc

    _set_session_cookie(response, raw_token)
    return UserOut.model_validate(user)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Log out and revoke the current session",
)
def logout(request: Request, db: Session = Depends(get_db)) -> Response:
    settings = get_settings()
    raw_token = request.cookies.get(settings.session_cookie_name)
    auth_service.revoke_session(db, raw_token)

    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_session_cookie(response)
    return response


@router.get("/me", response_model=UserOut, summary="Return the signed-in user")
def read_me(auth: CurrentAuth) -> UserOut:
    return UserOut.model_validate(auth.user)
