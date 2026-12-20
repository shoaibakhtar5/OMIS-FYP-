"""Search schema: EP-36 (FR-OM-03)."""

import uuid
from datetime import datetime
from typing import Literal

from app.schemas.common import CamelModel

SearchType = Literal["MEETING", "DECISION", "RISK", "TASK", "TRANSCRIPT"]


class SearchResult(CamelModel):
    """One matching record: its type, the meeting it belongs to and a short excerpt.
    The client highlights the search words in the excerpt."""

    type: SearchType
    # A transcript passage has a number id (as in EP-24); every id is sent as a string.
    id: str
    meeting_id: uuid.UUID
    meeting_title: str
    meeting_date: datetime
    excerpt: str
