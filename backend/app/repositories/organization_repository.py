"""Organization repository – create and read tenant organizations (DBR-02)."""

import uuid

from sqlalchemy.orm import Session

from app.core.enums import MeetingLanguage
from app.models.tenant import Organization


class OrganizationRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def create(
        self,
        *,
        name: str,
        retention_days: int = 30,
        default_language: MeetingLanguage = MeetingLanguage.EN,
        time_zone: str = "Asia/Karachi",
        consent_text: str = "",
    ) -> Organization:
        org = Organization(
            id=uuid.uuid4(),
            name=name,
            retention_days=retention_days,
            default_language=default_language,
            time_zone=time_zone,
            consent_text=consent_text,
        )
        self._db.add(org)
        self._db.flush()
        return org

    def get_by_id(self, org_id: uuid.UUID) -> Organization | None:
        return self._db.get(Organization, org_id)

    def update(
        self,
        org: Organization,
        *,
        name: str | None = None,
        retention_days: int | None = None,
        default_language: MeetingLanguage | None = None,
        time_zone: str | None = None,
        consent_text: str | None = None,
    ) -> Organization:
        if name is not None:
            org.name = name
        if retention_days is not None:
            org.retention_days = retention_days
        if default_language is not None:
            org.default_language = default_language
        if time_zone is not None:
            org.time_zone = time_zone
        if consent_text is not None:
            org.consent_text = consent_text
        self._db.flush()
        return org
