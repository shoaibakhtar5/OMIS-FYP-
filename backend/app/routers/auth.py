"""Auth router – EP-01 to EP-06 (UC-01 to UC-03, FR-UM-01 to FR-UM-06)."""

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.authorization import require_auth
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.rate_limit import enforce_login_rate_limit
from app.models.tenant import User
from app.schemas.auth import (
    LoginRequest,
    LogoutRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RefreshRequest,
    RegisterOrganizationRequest,
    TokenPair,
    UserResponse,
)
from app.schemas.common import MessageResponse
from app.services.auth_service import AuthService
from app.services.email_service import EmailService

router = APIRouter(prefix="/auth", tags=["EP-01 to EP-06 – Auth"])


def _user_to_response(user: User) -> UserResponse:
    return UserResponse.model_validate(
        {
            "id": user.id,
            "org_id": user.organization_id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "department": user.department,
            "status": user.status,
            "created_at": user.created_at,
            "last_login_at": user.last_login_at,
        }
    )


@router.post(
    "/register-organization",
    response_model=TokenPair,
    status_code=status.HTTP_201_CREATED,
    summary="EP-01 – Register organization and Super Admin (UC-01, FR-UM-01)",
)
def register_organization(
    body: RegisterOrganizationRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenPair:
    svc = AuthService(db, settings)
    _user, _org, access_token, refresh_token, expires_in = svc.register_organization(
        org_name=body.organization_name,
        admin_name=body.name,
        admin_email=str(body.email),
        admin_password=body.password,
    )
    return TokenPair(access_token=access_token, refresh_token=refresh_token, expires_in=expires_in)


@router.post(
    "/login",
    response_model=TokenPair,
    summary="EP-02 – Login (UC-02, FR-UM-02/03/04)",
    dependencies=[Depends(enforce_login_rate_limit)],
)
def login(
    body: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenPair:
    client_ip = request.client.host if request.client else "unknown"
    svc = AuthService(db, settings)
    _user, access_token, refresh_token, expires_in = svc.login(
        email=str(body.email),
        password=body.password,
        client_ip=client_ip,
    )
    return TokenPair(access_token=access_token, refresh_token=refresh_token, expires_in=expires_in)


@router.post(
    "/refresh",
    response_model=TokenPair,
    summary="EP-03 – Refresh access token (NFR-SEC-03)",
)
def refresh(
    body: RefreshRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenPair:
    svc = AuthService(db, settings)
    _user, access_token, new_refresh, expires_in = svc.refresh_tokens(
        raw_refresh=body.refresh_token
    )
    return TokenPair(access_token=access_token, refresh_token=new_refresh, expires_in=expires_in)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-04 – Logout and revoke session (FR-UM-05)",
)
def logout(
    body: LogoutRequest,
    current_user: User = Depends(require_auth()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    svc = AuthService(db, settings)
    svc.logout(user=current_user, raw_refresh=body.refresh_token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/password-reset/request",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-05 – Request password reset link (UC-03, FR-UM-06)",
)
def request_password_reset(
    body: PasswordResetRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    """FR-UM-06: always returns 204 whether or not the email is registered."""
    svc = AuthService(db, settings)
    raw_token = svc.request_password_reset(email=str(body.email))
    if raw_token:
        email_svc = EmailService(settings)
        link = f"{settings.frontend_app_url}/reset-password?token={raw_token}"
        email_svc.send_password_reset(to=str(body.email), link=link)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/password-reset/confirm",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-06 – Set password with reset/invitation token (UC-03, UC-04)",
)
def confirm_password_reset(
    body: PasswordResetConfirmRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    svc = AuthService(db, settings)
    svc.confirm_password_reset(raw_token=body.token, new_password=body.password)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
