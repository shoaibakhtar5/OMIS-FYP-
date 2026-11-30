"""Organization settings service (UC-06, FR-UM-15) and audit event retrieval (FR-UM-16)."""

import uuid
from datetime import datetime

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import MeetingLanguage
from app.core.exceptions import NotFoundError
from app.models.tenant import Organization
from app.models.workflow import AuditEvent
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.organization_repository import OrganizationRepository
from app.models.tenant import User


class OrganizationService:
    def __init__(self, db: Session, settings: Settings) -> None:
        self._db = db
        self._settings = settings
        self._orgs = OrganizationRepository(db)
        self._audit = AuditEventRepository(db)

    def get_settings(self, org_id: uuid.UUID) -> Organization:
        org = self._orgs.get_by_id(org_id)
        if org is None:
            raise NotFoundError("Organization not found.")
        return org

    def update_settings(
        self,
        *,
        actor: User,
        organization_name: str,
        retention_days: int,
        default_language: MeetingLanguage,
        time_zone: str,
        consent_text: str,
    ) -> Organization:
        org = self._orgs.get_by_id(actor.organization_id)
        if org is None:
            raise NotFoundError("Organization not found.")
        updated = self._orgs.update(
            org,
            name=organization_name,
            retention_days=retention_days,
            default_language=default_language,
            time_zone=time_zone,
            consent_text=consent_text,
        )
        self._audit.append(
            org_id=actor.organization_id,
            actor_id=actor.id,
            action="settings_updated",
            object_type="organization",
            object_id=str(actor.organization_id),
            object_label=organization_name,
            details={
                "retention_days": retention_days,
                "default_language": default_language,
                "time_zone": time_zone,
            },
        )
        self._db.commit()
        return updated

    def list_audit_events(
        self,
        *,
        org_id: uuid.UUID,
        page: int,
        page_size: int,
        from_dt: datetime | None = None,
        to_dt: datetime | None = None,
        actor_id: uuid.UUID | None = None,
        action: str | None = None,
    ) -> tuple[list[AuditEvent], int]:
        return self._audit.list_by_org(
            org_id,
            page=page,
            page_size=page_size,
            from_dt=from_dt,
            to_dt=to_dt,
            actor_id=actor_id,
            action=action,
        )
