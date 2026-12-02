"""Organization settings and audit log router – EP-12, EP-13 (UC-06, FR-UM-15/16).

The CEO only (docs/ISSUES.md #23).
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.authorization import require_role
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.enums import UserRole
from app.models.tenant import Organization, User
from app.repositories.user_repository import UserRepository
from app.schemas.common import Paginated
from app.schemas.organization import (
    AuditEventResponse,
    OrgSettings,
    UpdateOrgSettingsRequest,
)
from app.services.organization_service import OrganizationService

router = APIRouter(tags=["EP-12 to EP-13 – Organization & Audit"])


def _org_to_settings(org: Organization) -> OrgSettings:
    return OrgSettings(
        organization_name=org.name,
        retention_days=org.retention_days,
        default_language=org.default_language,
        time_zone=org.time_zone,
        consent_text=getattr(org, "consent_text", ""),
    )


@router.get(
    "/organization/settings",
    response_model=OrgSettings,
    summary="EP-12 – Get organization settings (UC-06, FR-UM-15)",
)
def get_settings_ep(
    current_user: User = Depends(require_role(UserRole.CEO)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrgSettings:
    svc = OrganizationService(db, settings)
    org = svc.get_settings(current_user.organization_id)
    return _org_to_settings(org)


@router.put(
    "/organization/settings",
    response_model=OrgSettings,
    summary="EP-12 – Update organization settings (UC-06, FR-UM-15)",
)
def update_settings_ep(
    body: UpdateOrgSettingsRequest,
    current_user: User = Depends(require_role(UserRole.CEO)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrgSettings:
    svc = OrganizationService(db, settings)
    updated = svc.update_settings(
        actor=current_user,
        organization_name=body.organization_name,
        retention_days=body.retention_days,
        default_language=body.default_language,
        time_zone=body.time_zone,
        consent_text=body.consent_text,
    )
    return _org_to_settings(updated)


@router.get(
    "/audit-events",
    response_model=Paginated[AuditEventResponse],
    summary="EP-13 – List audit events (FR-UM-16)",
)
def list_audit_events(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200, alias="pageSize"),
    from_dt: datetime | None = Query(default=None, alias="from"),
    to_dt: datetime | None = Query(default=None, alias="to"),
    actor_id: uuid.UUID | None = Query(default=None, alias="actorId"),
    action: str | None = Query(default=None),
    current_user: User = Depends(require_role(UserRole.CEO)),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Paginated[AuditEventResponse]:
    svc = OrganizationService(db, settings)
    # Enrich with actor names
    user_repo = UserRepository(db)
    events, total = svc.list_audit_events(
        org_id=current_user.organization_id,
        page=page,
        page_size=page_size,
        from_dt=from_dt,
        to_dt=to_dt,
        actor_id=actor_id,
        action=action,
    )
    # Build actor name cache
    actor_ids = {e.actor_id for e in events if e.actor_id}
    actor_names: dict[uuid.UUID, str] = {}
    for aid in actor_ids:
        u = user_repo.get_by_id(aid, current_user.organization_id)
        if u:
            actor_names[aid] = u.name

    items = [
        AuditEventResponse(
            id=str(e.id),
            actor_id=e.actor_id,
            actor_name=actor_names.get(e.actor_id) if e.actor_id else None,
            action=e.action,
            object_type=e.object_type,
            object_id=e.object_id,
            object_label=getattr(e, "object_label", ""),
            created_at=e.created_at,
        )
        for e in events
    ]
    return Paginated(items=items, total=total, page=page, page_size=page_size)
