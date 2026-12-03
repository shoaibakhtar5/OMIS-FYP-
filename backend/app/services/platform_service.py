"""Platform model: access requests and the platform Super Admin's work.

EP-01 and EP-43 to EP-48 (docs/ISSUES.md #23). The Super Admin belongs to no
organization and never reads meeting content (BR-07): nothing here touches meetings.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.enums import AuditAction, OrganizationStatus, TokenPurpose, UserRole, UserStatus
from app.core.exceptions import ConflictError, NotFoundError
from app.core.security import generate_opaque_token
from app.models.tenant import Organization, User
from app.models.workflow import AuditEvent
from app.repositories.audit_event_repository import AuditEventRepository
from app.repositories.auth_token_repository import AuthTokenRepository
from app.repositories.user_repository import UserRepository
from app.schemas.platform import OrganizationAccessRequest, PlatformOrganization


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class PlatformService:
    def __init__(self, db: Session, settings: Settings, *, now=lambda: datetime.now(UTC)):
        self._db = db
        self._settings = settings
        self._now = now
        self._users = UserRepository(db)
        self._tokens = AuthTokenRepository(db)
        self._audit = AuditEventRepository(db)

    # ---- EP-01: request access (public) ----------------------------------------

    def request_access(self, body: OrganizationAccessRequest) -> None:
        """Store the request as a PENDING organization. No account is created."""
        email = str(body.contact_email)
        if self._users.get_by_email(email):
            raise ConflictError(
                "An account with this e-mail address already exists.", code="EMAIL_TAKEN"
            )
        waiting = self._db.scalar(
            select(Organization.id).where(
                Organization.status == OrganizationStatus.PENDING,
                func.lower(Organization.contact_email) == email.lower(),
            )
        )
        if waiting:
            raise ConflictError(
                "A request from this e-mail address is already waiting.", code="REQUEST_PENDING"
            )
        org = Organization(
            name=body.organization_name,
            status=OrganizationStatus.PENDING,
            contact_name=body.contact_name,
            contact_email=email,
            message=body.message,
        )
        self._db.add(org)
        self._db.flush()
        self._audit.append(
            org_id=org.id,
            action=AuditAction.ORGANIZATION_REQUESTED,
            object_type="organization",
            object_id=str(org.id),
            object_label=org.name,
        )
        self._db.commit()

    # ---- EP-43: list -----------------------------------------------------------

    def list_organizations(
        self, *, status: OrganizationStatus | None, q: str | None, page: int, page_size: int
    ) -> tuple[list[PlatformOrganization], int]:
        """Every request and organization, newest request first."""
        stmt = select(Organization)
        if status is not None:
            stmt = stmt.where(Organization.status == status)
        if q and q.strip():
            pattern = f"%{_escape_like(q.strip())}%"
            stmt = stmt.where(
                or_(
                    Organization.name.ilike(pattern, escape="\\"),
                    Organization.contact_name.ilike(pattern, escape="\\"),
                    Organization.contact_email.ilike(pattern, escape="\\"),
                )
            )
        total = self._db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        orgs = self._db.scalars(
            stmt.order_by(Organization.created_at.desc(), Organization.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return self._views(list(orgs)), total

    def _views(self, orgs: list[Organization]) -> list[PlatformOrganization]:
        counts = (
            dict(
                self._db.execute(
                    select(User.organization_id, func.count())
                    .where(User.organization_id.in_([o.id for o in orgs]))
                    .group_by(User.organization_id)
                ).all()
            )
            if orgs
            else {}
        )
        return [
            PlatformOrganization(
                id=o.id,
                name=o.name,
                status=o.status,
                contact_name=o.contact_name,
                contact_email=o.contact_email,
                message=o.message,
                user_count=counts.get(o.id, 0),
                created_at=o.created_at,
                decided_at=o.decided_at,
                rejection_reason=o.rejection_reason,
            )
            for o in orgs
        ]

    def view(self, org: Organization) -> PlatformOrganization:
        return self._views([org])[0]

    def _organization(self, org_id: uuid.UUID, expected: OrganizationStatus, message: str):
        org = self._db.get(Organization, org_id)
        if org is None:
            raise NotFoundError("This organization does not exist.")
        if org.status != expected:
            raise ConflictError(message, code="INVALID_STATE")
        return org

    def _log(self, actor: User, action: AuditAction, org: Organization) -> None:
        """Platform events belong to the organization they concern (EP-48)."""
        self._audit.append(
            org_id=org.id,
            actor_id=actor.id,
            action=action,
            object_type="organization",
            object_id=str(org.id),
            object_label=org.name,
        )

    def _password_token(self, user: User) -> tuple[str, datetime]:
        """A one-time password link for an organization's account (FR-UM-10)."""
        self._tokens.revoke_all_for_user(user.id, user.organization_id, TokenPurpose.INVITATION)
        raw_token = generate_opaque_token()
        expires_at = self._now() + timedelta(days=self._settings.invitation_token_days)
        self._tokens.create(
            org_id=user.organization_id,
            user_id=user.id,
            purpose=TokenPurpose.INVITATION,
            raw_token=raw_token,
            expires_at=expires_at,
        )
        return raw_token, expires_at

    # ---- EP-44: approve --------------------------------------------------------

    def approve(self, actor: User, org_id: uuid.UUID) -> tuple[Organization, User, str, datetime]:
        """Activate the organization and create its first account: the contact
        person as CEO, INVITED, with a one-time password link."""
        org = self._organization(
            org_id,
            OrganizationStatus.PENDING,
            "Only a request waiting for approval can be approved.",
        )
        if self._users.get_by_email(org.contact_email):
            raise ConflictError(
                "An account with the contact e-mail address already exists.", code="EMAIL_TAKEN"
            )
        org.status = OrganizationStatus.ACTIVE
        org.decided_at = self._now()
        ceo = self._users.create(
            org_id=org.id,
            name=org.contact_name,
            email=org.contact_email,
            role=UserRole.CEO,
            status=UserStatus.INVITED,
        )
        raw_token, expires_at = self._password_token(ceo)
        self._log(actor, AuditAction.ORGANIZATION_APPROVED, org)
        self._db.commit()
        return org, ceo, raw_token, expires_at

    # ---- EP-45: reject ---------------------------------------------------------

    def reject(self, actor: User, org_id: uuid.UUID, reason: str | None) -> Organization:
        """Nothing is created; the request stays as REJECTED with the reason."""
        org = self._organization(
            org_id,
            OrganizationStatus.PENDING,
            "Only a request waiting for approval can be rejected.",
        )
        org.status = OrganizationStatus.REJECTED
        org.decided_at = self._now()
        org.rejection_reason = reason.strip() or None if reason else None
        self._log(actor, AuditAction.ORGANIZATION_REJECTED, org)
        self._db.commit()
        return org

    # ---- EP-46: suspend and reactivate -----------------------------------------

    def suspend(self, actor: User, org_id: uuid.UUID) -> Organization:
        """Its users are refused from now on (app/core/authorization.py) and their
        refresh tokens are revoked, so they sign in again after a reactivation. No
        data is deleted."""
        org = self._organization(
            org_id, OrganizationStatus.ACTIVE, "Only an active organization can be suspended."
        )
        org.status = OrganizationStatus.SUSPENDED
        self._tokens.revoke_refresh_tokens_of_org(org.id)
        self._log(actor, AuditAction.ORGANIZATION_SUSPENDED, org)
        self._db.commit()
        return org

    def reactivate(self, actor: User, org_id: uuid.UUID) -> Organization:
        org = self._organization(
            org_id,
            OrganizationStatus.SUSPENDED,
            "Only a suspended organization can be reactivated.",
        )
        org.status = OrganizationStatus.ACTIVE
        self._log(actor, AuditAction.ORGANIZATION_REACTIVATED, org)
        self._db.commit()
        return org

    # ---- EP-47: new link for the first account ---------------------------------

    def first_account_link(self, actor: User, org_id: uuid.UUID) -> tuple[User, str, datetime]:
        """The first account is the earliest CEO account of the organization."""
        org = self._organization(
            org_id, OrganizationStatus.ACTIVE, "The organization is not active."
        )
        first = self._db.scalar(
            select(User)
            .where(User.organization_id == org.id, User.role == UserRole.CEO)
            .order_by(User.created_at, User.id)
            .limit(1)
        )
        if first is None:
            raise NotFoundError("This organization has no CEO account.")
        raw_token, expires_at = self._password_token(first)
        self._audit.append(
            org_id=org.id,
            actor_id=actor.id,
            action=AuditAction.PASSWORD_LINK_ISSUED,
            object_type="user",
            object_id=str(first.id),
            object_label=first.name,
        )
        self._db.commit()
        return first, raw_token, expires_at

    # ---- EP-48: platform audit log ---------------------------------------------

    def audit_events(
        self,
        *,
        organization_id: uuid.UUID | None,
        from_dt: datetime | None,
        to_dt: datetime | None,
        actor_id: uuid.UUID | None,
        action: str | None,
        page: int,
        page_size: int,
    ) -> tuple[list[tuple[AuditEvent, str | None, str | None]], int]:
        """Every audit event, newest first, with the actor's and organization's names."""
        stmt = select(AuditEvent)
        if organization_id:
            stmt = stmt.where(AuditEvent.organization_id == organization_id)
        if from_dt:
            stmt = stmt.where(AuditEvent.created_at >= from_dt)
        if to_dt:
            stmt = stmt.where(AuditEvent.created_at <= to_dt)
        if actor_id:
            stmt = stmt.where(AuditEvent.actor_id == actor_id)
        if action:
            stmt = stmt.where(AuditEvent.action == action)
        total = self._db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        events = list(
            self._db.scalars(
                stmt.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
        )
        actor_ids = {e.actor_id for e in events if e.actor_id}
        org_ids = {e.organization_id for e in events if e.organization_id}
        actors = (
            dict(self._db.execute(select(User.id, User.name).where(User.id.in_(actor_ids))).all())
            if actor_ids
            else {}
        )
        orgs = (
            dict(
                self._db.execute(
                    select(Organization.id, Organization.name).where(Organization.id.in_(org_ids))
                ).all()
            )
            if org_ids
            else {}
        )
        rows = [(e, actors.get(e.actor_id), orgs.get(e.organization_id)) for e in events]
        return rows, total
