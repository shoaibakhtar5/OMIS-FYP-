"""Access requests and platform administration – EP-01, EP-43 to EP-48 (docs/ISSUES.md #23)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Body, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.authorization import require_super_admin
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.enums import OrganizationStatus
from app.core.rate_limit import enforce_access_request_rate_limit
from app.models.tenant import User
from app.routers.users import build_password_link, user_to_response
from app.schemas.auth import PasswordLink
from app.schemas.common import Paginated
from app.schemas.platform import (
    ApproveOrganizationResponse,
    OrganizationAccessRequest,
    OrganizationAccessRequestResult,
    PlatformAuditEvent,
    PlatformOrganization,
    RejectOrganizationRequest,
)
from app.services.email_service import EmailService
from app.services.platform_service import PlatformService

router = APIRouter(tags=["EP-01, EP-43 to EP-48 – Platform"])


def _password_link(
    settings: Settings, user: User, org_name: str, raw_token: str, expires_at: datetime
) -> PasswordLink:
    """E-mail the link when mail is set up; otherwise return it to show once."""
    email_sent = False
    if settings.is_email_configured:
        EmailService(settings).send_invitation(
            to=user.email,
            name=user.name,
            org_name=org_name,
            link=f"{settings.frontend_app_url}/setup-password?token={raw_token}",
        )
        email_sent = True
    return build_password_link(raw_token, expires_at, settings=settings, email_sent=email_sent)


@router.post(
    "/organization-requests",
    response_model=OrganizationAccessRequestResult,
    status_code=status.HTTP_201_CREATED,
    summary="EP-01 – Ask for an organization to join OMIS (public)",
    dependencies=[Depends(enforce_access_request_rate_limit)],
)
def request_organization_access(
    body: OrganizationAccessRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrganizationAccessRequestResult:
    PlatformService(db, settings).request_access(body)
    return OrganizationAccessRequestResult()


@router.get(
    "/platform/organizations",
    response_model=Paginated[PlatformOrganization],
    summary="EP-43 – List access requests and organizations",
)
def list_organizations(
    status_filter: OrganizationStatus | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200, alias="pageSize"),
    _admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Paginated[PlatformOrganization]:
    items, total = PlatformService(db, settings).list_organizations(
        status=status_filter, q=q, page=page, page_size=page_size
    )
    return Paginated(items=items, total=total, page=page, page_size=page_size)


@router.post(
    "/platform/organizations/{organization_id}/approve",
    response_model=ApproveOrganizationResponse,
    summary="EP-44 – Approve an access request; creates the first CEO account",
)
def approve_organization(
    organization_id: uuid.UUID,
    admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ApproveOrganizationResponse:
    service = PlatformService(db, settings)
    org, ceo, raw_token, expires_at = service.approve(admin, organization_id)
    return ApproveOrganizationResponse(
        organization=service.view(org),
        first_account=user_to_response(ceo),
        password_link=_password_link(settings, ceo, org.name, raw_token, expires_at),
    )


@router.post(
    "/platform/organizations/{organization_id}/reject",
    response_model=PlatformOrganization,
    summary="EP-45 – Reject an access request",
)
def reject_organization(
    organization_id: uuid.UUID,
    body: RejectOrganizationRequest | None = Body(default=None),
    admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PlatformOrganization:
    service = PlatformService(db, settings)
    org = service.reject(admin, organization_id, body.reason if body else None)
    return service.view(org)


@router.post(
    "/platform/organizations/{organization_id}/suspend",
    response_model=PlatformOrganization,
    summary="EP-46 – Suspend an organization",
)
def suspend_organization(
    organization_id: uuid.UUID,
    admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PlatformOrganization:
    service = PlatformService(db, settings)
    return service.view(service.suspend(admin, organization_id))


@router.post(
    "/platform/organizations/{organization_id}/reactivate",
    response_model=PlatformOrganization,
    summary="EP-46 – Reactivate a suspended organization",
)
def reactivate_organization(
    organization_id: uuid.UUID,
    admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PlatformOrganization:
    service = PlatformService(db, settings)
    return service.view(service.reactivate(admin, organization_id))


@router.post(
    "/platform/organizations/{organization_id}/first-account/password-link",
    response_model=PasswordLink,
    summary="EP-47 – New password link for the organization's first account",
)
def issue_first_account_link(
    organization_id: uuid.UUID,
    admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PasswordLink:
    service = PlatformService(db, settings)
    first, raw_token, expires_at = service.first_account_link(admin, organization_id)
    org_name = first.organization.name if first.organization else "OMIS"
    return _password_link(settings, first, org_name, raw_token, expires_at)


@router.get(
    "/platform/audit-events",
    response_model=Paginated[PlatformAuditEvent],
    summary="EP-48 – Audit log of the whole platform",
)
def list_platform_audit_events(
    organization_id: uuid.UUID | None = Query(default=None, alias="organizationId"),
    from_dt: datetime | None = Query(default=None, alias="from"),
    to_dt: datetime | None = Query(default=None, alias="to"),
    actor_id: uuid.UUID | None = Query(default=None, alias="actorId"),
    action: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200, alias="pageSize"),
    _admin: User = Depends(require_super_admin()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Paginated[PlatformAuditEvent]:
    rows, total = PlatformService(db, settings).audit_events(
        organization_id=organization_id,
        from_dt=from_dt,
        to_dt=to_dt,
        actor_id=actor_id,
        action=action,
        page=page,
        page_size=page_size,
    )
    items = [
        PlatformAuditEvent(
            id=str(e.id),
            actor_id=e.actor_id,
            actor_name=actor_name,
            action=e.action,
            object_type=e.object_type,
            object_id=e.object_id,
            object_label=e.object_label,
            created_at=e.created_at,
            organization_id=e.organization_id,
            organization_name=org_name,
        )
        for e, actor_name, org_name in rows
    ]
    return Paginated(items=items, total=total, page=page, page_size=page_size)
