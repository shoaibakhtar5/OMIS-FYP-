"""Meetings router: EP-14 to EP-16 (UC-07, UC-08, UC-11, UC-12, FR-MM-01 to 03)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access, require_role
from app.core.database import get_db
from app.core.enums import MeetingStatus, UserRole
from app.models.tenant import User
from app.schemas.common import Paginated
from app.schemas.meeting import MeetingResponse, ScheduleMeetingRequest, UpdateMeetingRequest
from app.services.meeting_service import MeetingService

router = APIRouter(prefix="/meetings", tags=["EP-14 to EP-16 – Meetings"])

# BR-15: only these roles schedule meetings; editing, cancelling and deleting are
# further limited to the meeting's organizer in the service.
MANAGER_ROLES = (
    UserRole.CEO,
    UserRole.PROJECT_MANAGER,
    UserRole.HR_MANAGER,
    UserRole.MARKETING_MANAGER,
)


@router.post(
    "",
    response_model=MeetingResponse,
    status_code=status.HTTP_201_CREATED,
    summary="EP-14 – Schedule a meeting (UC-07, FR-MM-01)",
)
def schedule_meeting(
    body: ScheduleMeetingRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> MeetingResponse:
    return MeetingService(db).schedule(current_user, body)


@router.get(
    "",
    response_model=Paginated[MeetingResponse],
    summary="EP-14 – List meetings the user may see (UC-11, FR-MM-03)",
)
def list_meetings(
    status_filter: MeetingStatus | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None, max_length=200),
    start_from: datetime | None = Query(default=None, alias="from"),
    start_to: datetime | None = Query(default=None, alias="to"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200, alias="pageSize"),
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
) -> Paginated[MeetingResponse]:
    items, total = MeetingService(db).list_meetings(
        current_user,
        status=status_filter,
        q=q,
        start_from=start_from,
        start_to=start_to,
        page=page,
        page_size=page_size,
    )
    return Paginated(items=items, total=total, page=page, page_size=page_size)


@router.get(
    "/{meeting_id}",
    response_model=MeetingResponse,
    summary="EP-15 – View a meeting",
)
def get_meeting(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
) -> MeetingResponse:
    return MeetingService(db).get(current_user, meeting_id)


@router.patch(
    "/{meeting_id}",
    response_model=MeetingResponse,
    summary="EP-15 – Edit a meeting (UC-08, FR-MM-02)",
)
def update_meeting(
    meeting_id: uuid.UUID,
    body: UpdateMeetingRequest,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> MeetingResponse:
    return MeetingService(db).update(current_user, meeting_id, body)


@router.post(
    "/{meeting_id}/cancel",
    response_model=MeetingResponse,
    summary="EP-16 – Cancel a meeting (UC-08, FR-MM-02)",
)
def cancel_meeting(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> MeetingResponse:
    return MeetingService(db).cancel(current_user, meeting_id)


@router.delete(
    "/{meeting_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="EP-16 – Delete a meeting (UC-12, BR-10)",
)
def delete_meeting(
    meeting_id: uuid.UUID,
    current_user: User = Depends(require_role(*MANAGER_ROLES)),
    db: Session = Depends(get_db),
) -> Response:
    MeetingService(db).delete(current_user, meeting_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
