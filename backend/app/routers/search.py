"""Search router: EP-36, keyword search over meeting history (UC-21, Extended)."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access
from app.core.database import get_db
from app.models.tenant import User
from app.schemas.search import SearchResult, SearchType
from app.services.search_service import SearchService

router = APIRouter(tags=["EP-36 – Search"])


@router.get(
    "/search",
    response_model=list[SearchResult],
    summary="EP-36 – Keyword search with filters; only records the caller may see (FR-OM-01)",
)
def search(
    q: str,
    start_from: datetime | None = Query(default=None, alias="from"),
    start_to: datetime | None = Query(default=None, alias="to"),
    kind: SearchType | None = Query(default=None, alias="type"),
    participant_id: uuid.UUID | None = Query(default=None, alias="participantId"),
    current_user: User = Depends(require_meeting_access()),  # not the Super Admin (BR-07)
    db: Session = Depends(get_db),
) -> list[SearchResult]:
    return SearchService(db).search(
        current_user,
        q,
        start_from=start_from,
        start_to=start_to,
        kind=kind,
        participant_id=participant_id,
    )
