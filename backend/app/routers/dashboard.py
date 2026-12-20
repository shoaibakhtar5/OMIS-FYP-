"""Dashboard router: EP-35 (SRS 4.6, Table 17).

Every organization role has a dashboard. The platform Super Admin has none and never
sees meeting content (BR-07), so require_meeting_access refuses the role.
"""

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.authorization import require_meeting_access
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import DomainValidationError
from app.models.tenant import User
from app.schemas.dashboard import Dashboard
from app.services.dashboard_service import DashboardService

PERIODS = (7, 30, 90)  # FR-DB-11

router = APIRouter(prefix="/dashboard", tags=["EP-35 – Dashboard"])


@router.get(
    "",
    response_model=None,
    responses={200: {"model": Dashboard}},
    summary="EP-35 – The dashboard of the user's role; with widget, only that widget",
)
def get_dashboard(
    days: int = Query(default=30, description="7, 30 or 90"),
    widget: str | None = Query(default=None),
    start_from: datetime | None = Query(default=None, alias="from"),
    start_to: datetime | None = Query(default=None, alias="to"),
    current_user: User = Depends(require_meeting_access()),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    if days not in PERIODS:
        raise DomainValidationError(
            "Choose 7, 30 or 90 days.",
            errors=[{"field": "query.days", "message": "Choose 7, 30 or 90 days.", "type": "enum"}],
        )
    return DashboardService(db, settings).get(
        current_user, days=days, widget=widget, start_from=start_from, start_to=start_to
    )
