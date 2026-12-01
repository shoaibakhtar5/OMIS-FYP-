"""Health check endpoint verifying API and PostgreSQL connectivity."""

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.exceptions import error_payload

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Health check response schema."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    status: str
    database: str


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check API and database health",
)
def health_check(db: Session = Depends(get_db)) -> HealthResponse | JSONResponse:
    """Verify the API process is up and PostgreSQL responds to a lightweight query."""
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=error_payload(
                code="DATABASE_UNAVAILABLE",
                message="Database connection check failed.",
            ),
        )
    return HealthResponse(status="ok", database="ok")
