"""Notification router: EP-37 (FR-NT-02, UC-22). Every signed-in user has a list;
each user sees and marks only their own notifications."""

import uuid

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.authorization import require_auth
from app.core.database import get_db
from app.models.tenant import User
from app.schemas.notification import NotificationList
from app.services.notification_service import NotificationService

router = APIRouter(prefix="/notifications", tags=["EP-37 – Notifications"])


@router.get("", response_model=NotificationList, summary="EP-37 – Own notifications, newest first")
def list_notifications(
    # The bell asks every minute: that is not activity (NFR-SEC-14).
    current_user: User = Depends(require_auth(touch=False)),
    db: Session = Depends(get_db),
) -> NotificationList:
    return NotificationService(db).list(current_user)


@router.post(
    "/read-all",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-37 – Mark all own notifications as read",
)
def mark_all_read(
    current_user: User = Depends(require_auth()),
    db: Session = Depends(get_db),
) -> Response:
    NotificationService(db).mark_all_read(current_user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{notification_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-37 – Mark one own notification as read",
)
def mark_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(require_auth()),
    db: Session = Depends(get_db),
) -> Response:
    NotificationService(db).mark_read(current_user, notification_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
