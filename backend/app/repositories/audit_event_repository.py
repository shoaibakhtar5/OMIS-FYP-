"""Audit event repository – append-only writes (DBR-07, FR-UM-16)."""

import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.models.workflow import AuditEvent

logger = get_logger(__name__)


class AuditEventRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def append(
        self,
        *,
        org_id: uuid.UUID | None,
        action: str,
        object_type: str,
        actor_id: uuid.UUID | None = None,
        object_id: str | None = None,
        object_label: str = "",
        details: dict | None = None,
    ) -> AuditEvent | None:
        """DBR-07: audit rows are only inserted, never updated or deleted.

        audit_events.organization_id is NOT NULL (docs/ISSUES.md #2). The platform
        Super Admin's own events (sign-in, sign-out, password) concern no organization,
        so, like failed logins for unknown e-mails, they go to the application log.
        """
        if org_id is None:
            logger.info(
                "Platform audit event",
                extra={
                    "extra_data": {
                        "action": str(action),
                        "actor_id": str(actor_id) if actor_id else None,
                        "object_type": object_type,
                        "object_id": object_id,
                    }
                },
            )
            return None
        event = AuditEvent(
            organization_id=org_id,
            actor_id=actor_id,
            action=action,
            object_type=object_type,
            object_id=object_id,
            object_label=object_label,
            details=details,
        )
        self._db.add(event)
        self._db.flush()
        return event

    def list_by_org(
        self,
        org_id: uuid.UUID,
        *,
        page: int = 1,
        page_size: int = 50,
        from_dt: datetime | None = None,
        to_dt: datetime | None = None,
        actor_id: uuid.UUID | None = None,
        action: str | None = None,
    ) -> tuple[list[AuditEvent], int]:
        base = select(AuditEvent).where(AuditEvent.organization_id == org_id)
        if from_dt:
            base = base.where(AuditEvent.created_at >= from_dt)
        if to_dt:
            base = base.where(AuditEvent.created_at <= to_dt)
        if actor_id:
            base = base.where(AuditEvent.actor_id == actor_id)
        if action:
            base = base.where(AuditEvent.action == action)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        rows = self._db.scalars(
            base.order_by(AuditEvent.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(rows), total
