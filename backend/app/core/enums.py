"""Shared domain enums matching SDS Section 3.5 and frontend TypeScript types."""

from enum import StrEnum


class UserRole(StrEnum):
    """Six OMIS user roles (FR-UM-08, BR-01). Values match the API contract (UPPER_SNAKE_CASE)."""

    SUPER_ADMIN = "SUPER_ADMIN"
    CEO = "CEO"
    PROJECT_MANAGER = "PROJECT_MANAGER"
    EMPLOYEE = "EMPLOYEE"
    HR_MANAGER = "HR_MANAGER"
    MARKETING_MANAGER = "MARKETING_MANAGER"


class UserStatus(StrEnum):
    """Lifecycle status of a user account (UC-04, UC-05, DBR-03). Values match API contract."""

    INVITED = "INVITED"
    ACTIVE = "ACTIVE"
    DEACTIVATED = "DEACTIVATED"


class TokenPurpose(StrEnum):
    """Purpose of a persisted hashed token in auth_tokens (SDS Table 46)."""

    REFRESH = "refresh"
    PASSWORD_RESET = "password_reset"
    INVITATION = "invitation"


class MeetingLanguage(StrEnum):
    """Primary language setting for an organization or meeting (CON-04)."""

    EN = "en"
    UR = "ur"
    MIXED = "mixed"


class MeetingStatus(StrEnum):
    """Meeting lifecycle states (DD-12)."""

    SCHEDULED = "scheduled"
    IN_PROGRESS = "in_progress"
    ENDED = "ended"
    CANCELLED = "cancelled"


class RecordingSource(StrEnum):
    """Two OMIS recording input paths (SDS 2.1)."""

    LIVE = "live"
    UPLOAD = "upload"


class ProcessingStatus(StrEnum):
    """Recording processing pipeline states (FR-MM-11, Figure 3)."""

    UPLOADED = "uploaded"
    RECORDED = "recorded"
    QUEUED = "queued"
    TRANSCRIBING = "transcribing"
    DIARIZING = "diarizing"
    AWAITING_SPEAKER_MAPPING = "awaiting_speaker_mapping"
    ANALYZING = "analyzing"
    READY = "ready"
    FAILED = "failed"


class JobStage(StrEnum):
    """Processing job stages (SDS Table 47)."""

    TRANSCRIBE_DIARIZE = "transcribe_diarize"
    ANALYZE = "analyze"


class JobState(StrEnum):
    """Processing job execution states (SDS Table 47)."""

    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class AnalysisLanguage(StrEnum):
    """Generated summary language (FR-MA-11, SDS Table 48)."""

    EN = "en"
    UR = "ur"


class SourceItemType(StrEnum):
    """Item types linked to transcript segments via source_refs (DD-08)."""

    DECISION = "decision"
    RISK = "risk"
    TASK = "task"


class TaskStatus(StrEnum):
    """Task lifecycle states (BR-09, Table 16)."""

    SUGGESTED = "suggested"
    APPROVED = "approved"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    REJECTED = "rejected"


class TaskOrigin(StrEnum):
    """Origin of a task record (FR-TM-17)."""

    SYSTEM = "system"
    MANUAL = "manual"


class TaskAction(StrEnum):
    """Audit actions recorded in task_history (FR-TM-10, Table 49)."""

    CREATED = "created"
    EDITED = "edited"
    APPROVED = "approved"
    REJECTED = "rejected"
    REASSIGNED = "reassigned"
    STATUS_CHANGED = "status_changed"


class NotificationType(StrEnum):
    """Generic notification categories (FR-NT-01, FR-NT-04)."""

    TASK_APPROVED = "task_approved"
    MEETING_SCHEDULED = "meeting_scheduled"
    MEETING_UPDATED = "meeting_updated"
    MEETING_CANCELLED = "meeting_cancelled"
    RECORDING_PROCESSED = "recording_processed"
    TASKS_PENDING_REVIEW = "tasks_pending_review"
