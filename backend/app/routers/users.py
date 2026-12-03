"""Users router – EP-07 to EP-11 (UC-04/05, FR-UM-07 to FR-UM-14)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.authorization import require_auth, require_role
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.enums import UserRole
from app.models.tenant import User
from app.repositories.organization_repository import OrganizationRepository
from app.schemas.auth import PasswordLink, ProfileResponse, UserResponse
from app.schemas.common import Paginated
from app.schemas.user import (
    CreateUserRequest,
    CreateUserResponse,
    DirectoryEntry,
    UpdateProfileRequest,
    UpdateUserRequest,
)
from app.services.email_service import EmailService
from app.services.user_service import UserService

router = APIRouter(prefix="/users", tags=["EP-07 to EP-11 – Users"])

# docs/ISSUES.md #23: inside an organization the CEO and the HR Manager manage
# users (EP-07 to EP-09); the platform Super Admin does not.
USER_ADMIN_ROLES = (UserRole.CEO, UserRole.HR_MANAGER)

MANAGER_ROLES_FOR_DIRECTORY = frozenset(
    {UserRole.CEO, UserRole.PROJECT_MANAGER, UserRole.HR_MANAGER, UserRole.MARKETING_MANAGER}
)


def user_to_response(user: User) -> UserResponse:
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


def build_password_link(
    raw_token: str,
    expires_at: datetime,
    *,
    settings: Settings,
    email_sent: bool = False,
) -> PasswordLink:
    link = None if email_sent else f"{settings.frontend_app_url}/setup-password?token={raw_token}"
    return PasswordLink(link=link, expires_at=expires_at, email_sent=email_sent)


@router.get(
    "",
    response_model=Paginated[UserResponse],
    summary="EP-07 – List users (FR-UM-07)",
)
def list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200, alias="pageSize"),
    current_user: User = Depends(require_role(*USER_ADMIN_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Paginated[UserResponse]:
    svc = UserService(db, settings)
    users, total = svc.list_users(
        org_id=current_user.organization_id, page=page, page_size=page_size
    )
    return Paginated(
        items=[user_to_response(u) for u in users],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "",
    response_model=CreateUserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="EP-07 – Create user (UC-04, FR-UM-07/10)",
)
def create_user(
    body: CreateUserRequest,
    current_user: User = Depends(require_role(*USER_ADMIN_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> CreateUserResponse:
    svc = UserService(db, settings)
    new_user, raw_token, expires_at = svc.create_user(
        actor=current_user,
        name=body.name,
        email=str(body.email),
        role=body.role,
        department=body.department,
    )
    email_sent = False
    email_svc = EmailService(settings)
    if settings.is_email_configured:
        org_repo = OrganizationRepository(db)
        org = org_repo.get_by_id(current_user.organization_id)
        org_name = org.name if org else "OMIS"
        link = f"{settings.frontend_app_url}/setup-password?token={raw_token}"
        email_svc.send_invitation(
            to=str(body.email),
            name=body.name,
            org_name=org_name,
            link=link,
        )
        email_sent = True
    password_link = build_password_link(
        raw_token, expires_at, settings=settings, email_sent=email_sent
    )
    return CreateUserResponse(user=user_to_response(new_user), password_link=password_link)


@router.get(
    "/directory",
    response_model=list[DirectoryEntry],
    summary="EP-10 – User directory for pickers (FR-UM-13)",
)
def user_directory(
    current_user: User = Depends(require_auth()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[DirectoryEntry]:
    from app.core.exceptions import ForbiddenError

    if current_user.role not in MANAGER_ROLES_FOR_DIRECTORY:
        raise ForbiddenError("Only manager roles can access the user directory.")
    svc = UserService(db, settings)
    users = svc.list_directory(org_id=current_user.organization_id)
    return [
        DirectoryEntry(id=u.id, name=u.name, role=u.role, department=u.department) for u in users
    ]


def _profile_response(user: User, db: Session) -> ProfileResponse:
    """The user plus their own organization's name (UI-01) and recording notice
    (ISSUES #25). The organization is
    taken from the signed-in user, never from the request (DD-05)."""
    org = (
        OrganizationRepository(db).get_by_id(user.organization_id) if user.organization_id else None
    )
    return ProfileResponse.model_validate(
        {
            **user_to_response(user).model_dump(),
            "organization_name": org.name if org else None,
            "consent_text": org.consent_text if org else None,
        }
    )


@router.get(
    "/me",
    response_model=ProfileResponse,
    summary="EP-11 – Get own profile (FR-UM-14, UI-01)",
)
def get_profile(
    current_user: User = Depends(require_auth()),
    db: Session = Depends(get_db),
) -> ProfileResponse:
    return _profile_response(current_user, db)


@router.patch(
    "/me",
    response_model=ProfileResponse,
    summary="EP-11 – Update own profile (FR-UM-14, UI-01)",
)
def update_profile(
    body: UpdateProfileRequest,
    current_user: User = Depends(require_auth()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ProfileResponse:
    svc = UserService(db, settings)
    updated = svc.update_profile(
        user=current_user,
        name=body.name,
        department=body.department,
        current_password=body.current_password,
        new_password=body.new_password,
    )
    return _profile_response(updated, db)


@router.patch(
    "/{user_id}",
    response_model=UserResponse,
    summary="EP-08 – Update user (UC-05, FR-UM-09)",
)
def update_user(
    user_id: uuid.UUID,
    body: UpdateUserRequest,
    current_user: User = Depends(require_role(*USER_ADMIN_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserResponse:
    svc = UserService(db, settings)
    updated = svc.update_user(
        actor=current_user,
        target_id=user_id,
        name=body.name,
        role=body.role,
        department=body.department,
        status=body.status,
    )
    return user_to_response(updated)


@router.post(
    "/{user_id}/password-link",
    response_model=PasswordLink,
    summary="EP-09 – Issue password setup link (FR-UM-10)",
)
def issue_password_link(
    user_id: uuid.UUID,
    current_user: User = Depends(require_role(*USER_ADMIN_ROLES)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PasswordLink:
    svc = UserService(db, settings)
    raw_token, expires_at = svc.issue_password_link(actor=current_user, target_id=user_id)
    email_sent = False
    if settings.is_email_configured:
        from app.repositories.user_repository import UserRepository

        user_repo = UserRepository(db)
        target = user_repo.get_by_id(user_id, current_user.organization_id)
        if target:
            link = f"{settings.frontend_app_url}/setup-password?token={raw_token}"
            EmailService(settings).send_invitation(
                to=target.email, name=target.name, org_name="OMIS", link=link
            )
            email_sent = True
    return build_password_link(raw_token, expires_at, settings=settings, email_sent=email_sent)
