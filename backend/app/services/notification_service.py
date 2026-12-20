"""Notifications: EP-37 and the events that create them (FR-NT-01 to FR-NT-04, UC-22).

A notification carries a short, generic message and the meeting id to open, never
meeting content: no summary, transcript, decision or risk, and not even the title
(FR-NT-04, BR-06). Who may then open the meeting is checked when they open it.

Created here (backend):
- TASK_APPROVED: a task becomes someone's (approved, approved in a batch, added by
  hand, or reassigned to them). Also e-mailed (FR-NT-03).
- MEETING_SCHEDULED, MEETING_CHANGED, MEETING_CANCELLED: for the participants other
  than the organizer, who made the change. Scheduling is also e-mailed (FR-NT-03).
Created by the worker (worker/notify.py): PROCESSING_FINISHED for the organizer and
REVIEW_WAITING for the organizer, who reviews the suggested tasks.

The caller commits: a notification is saved together with the change it reports.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.enums import NotificationType
from app.core.exceptions import NotFoundError
from app.models.tenant import User
from app.models.workflow import Notification
from app.schemas.notification import NotificationList, NotificationResponse
from app.services.email_service import EmailService

MESSAGES = {
    NotificationType.TASK_APPROVED: "A task was assigned to you.",
    NotificationType.MEETING_SCHEDULED: "You were invited to a meeting.",
    NotificationType.MEETING_CHANGED: "A meeting you are invited to was changed.",
    NotificationType.MEETING_CANCELLED: "A meeting you were invited to was cancelled.",
}
# FR-NT-03: sent by e-mail too, to users who turned e-mail on in their profile.
EMAILED = {NotificationType.TASK_APPROVED, NotificationType.MEETING_SCHEDULED}
# The newest notifications listed; the unread count covers all of them.
LIST_LIMIT = 50


class NotificationService:
    def __init__(self, db: Session, *, now=lambda: datetime.now(UTC)) -> None:
        self._db = db
        self._now = now

    # ---- creating ---------------------------------------------------------------------

    def notify(
        self,
        org_id: uuid.UUID,
        user_ids: set[uuid.UUID],
        kind: NotificationType,
        meeting_id: uuid.UUID | None,
    ) -> None:
        """One notification per user (FR-NT-01); does not commit."""
        user_ids = {u for u in user_ids if u}
        if not user_ids:
            return
        message = MESSAGES[kind]
        for user_id in user_ids:
            self._db.add(
                Notification(
                    organization_id=org_id,
                    user_id=user_id,
                    type=kind,
                    message=message,
                    meeting_id=meeting_id,
                )
            )
        self._db.flush()
        if kind in EMAILED:
            self._email(org_id, user_ids, message)

    def _email(self, org_id: uuid.UUID, user_ids: set[uuid.UUID], message: str) -> None:
        """FR-NT-03: the same generic text, with no meeting content (FR-NT-04)."""
        recipients = self._db.scalars(
            select(User.email).where(
                User.id.in_(user_ids),
                User.organization_id == org_id,
                User.email_notifications.is_(True),
            )
        ).all()
        email = EmailService(get_settings())
        for address in recipients:
            email.send_notification(to=address, message=message)

    # ---- EP-37 --------------------------------------------------------------------------

    def _own(self, user: User):
        """The user's notifications. The platform Super Admin belongs to no
        organization and gets none (organization_id is required on each)."""
        return Notification.user_id == user.id, Notification.organization_id == user.organization_id

    def list(self, user: User) -> NotificationList:
        """Newest first (UC-22 step 4), with the number still unread (FR-NT-02)."""
        rows = self._db.scalars(
            select(Notification)
            .where(*self._own(user))
            .order_by(Notification.created_at.desc(), Notification.id)
            .limit(LIST_LIMIT)
        ).all()
        unread = self._db.scalar(
            select(func.count()).where(*self._own(user), Notification.read_at.is_(None))
        )
        return NotificationList(
            items=[NotificationResponse.model_validate(n) for n in rows], unread_count=unread or 0
        )

    def mark_read(self, user: User, notification_id: uuid.UUID) -> None:
        """Another user's notification is "not found" (it is not theirs to see)."""
        notification = self._db.scalar(
            select(Notification).where(Notification.id == notification_id, *self._own(user))
        )
        if notification is None:
            raise NotFoundError("This notification does not exist.")
        if notification.read_at is None:
            notification.read_at = self._now()
        self._db.commit()

    def mark_all_read(self, user: User) -> None:
        self._db.execute(
            update(Notification)
            .where(*self._own(user), Notification.read_at.is_(None))
            .values(read_at=self._now())
        )
        self._db.commit()
