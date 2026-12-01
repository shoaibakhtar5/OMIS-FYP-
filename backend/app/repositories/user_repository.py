"""User repository – parameterized queries, always scoped by organization_id (DBR-02)."""

import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.enums import UserRole, UserStatus
from app.models.tenant import User


class UserRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    # ---- lookups -------------------------------------------------------

    def get_by_id(self, user_id: uuid.UUID, org_id: uuid.UUID) -> User | None:
        """FR-UM-13: always scope by organization."""
        return (
            self._db.get(User, user_id)
            if self._db.get(User, user_id) and self._db.get(User, user_id).organization_id == org_id
            else None
        )

    def get_by_id_unscoped(self, user_id: uuid.UUID) -> User | None:
        """Used internally when org_id is not yet known (e.g. token decode)."""
        return self._db.get(User, user_id)

    def get_by_email(self, email: str) -> User | None:
        """Case-insensitive email lookup (global across orgs, used for login)."""
        stmt = select(User).where(func.lower(User.email) == email.lower())
        return self._db.scalar(stmt)

    def list_by_org(
        self,
        org_id: uuid.UUID,
        *,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[User], int]:
        """Paginated list of all users in an organization (EP-07)."""
        base = select(User).where(User.organization_id == org_id)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        rows = self._db.scalars(
            base.order_by(User.name).offset((page - 1) * page_size).limit(page_size)
        ).all()
        return list(rows), total

    def list_active_by_org(self, org_id: uuid.UUID) -> list[User]:
        """Active users for the participant/owner directory (EP-10)."""
        stmt = (
            select(User)
            .where(User.organization_id == org_id, User.status == UserStatus.ACTIVE)
            .order_by(User.name)
        )
        return list(self._db.scalars(stmt).all())

    def count_active_super_admins(self, org_id: uuid.UUID) -> int:
        """Guard against removing the last Super Admin (FR-UM-09, BR-14)."""
        stmt = select(func.count()).where(
            User.organization_id == org_id,
            User.role == UserRole.SUPER_ADMIN,
            User.status == UserStatus.ACTIVE,
        )
        return self._db.scalar(stmt) or 0

    # ---- mutations -------------------------------------------------------

    def create(
        self,
        *,
        org_id: uuid.UUID,
        name: str,
        email: str,
        role: UserRole,
        department: str | None = None,
        status: UserStatus = UserStatus.INVITED,
        password_hash: str | None = None,
    ) -> User:
        user = User(
            id=uuid.uuid4(),
            organization_id=org_id,
            name=name,
            email=email.lower(),
            role=role,
            department=department,
            status=status,
            password_hash=password_hash,
        )
        self._db.add(user)
        self._db.flush()
        return user

    def update(
        self,
        user: User,
        *,
        name: str | None = None,
        role: UserRole | None = None,
        department: str | None = None,
        status: UserStatus | None = None,
        password_hash: str | None = None,
        failed_login_count: int | None = None,
        locked_until: datetime | None = None,
        last_login_at: datetime | None = None,
        email_notifications: bool | None = None,
    ) -> User:
        if name is not None:
            user.name = name
        if role is not None:
            user.role = role
        if department is not None:
            user.department = department
        if status is not None:
            user.status = status
        if password_hash is not None:
            user.password_hash = password_hash
        if failed_login_count is not None:
            user.failed_login_count = failed_login_count
        if locked_until is not None:
            user.locked_until = locked_until
        if last_login_at is not None:
            user.last_login_at = last_login_at
        if email_notifications is not None:
            user.email_notifications = email_notifications
        self._db.flush()
        return user

    def clear_lockout(self, user: User) -> User:
        user.failed_login_count = 0
        user.locked_until = None
        self._db.flush()
        return user
