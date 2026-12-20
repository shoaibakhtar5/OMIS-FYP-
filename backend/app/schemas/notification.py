"""Notification schemas: EP-37 (openapi Notification, NotificationList)."""

import uuid
from datetime import datetime

from app.core.enums import NotificationType
from app.schemas.common import CamelModel


class NotificationResponse(CamelModel):
    """Generic text only, never meeting content (FR-NT-04)."""

    id: uuid.UUID
    type: NotificationType
    message: str
    meeting_id: uuid.UUID | None
    read_at: datetime | None
    created_at: datetime


class NotificationList(CamelModel):
    items: list[NotificationResponse]
    unread_count: int
