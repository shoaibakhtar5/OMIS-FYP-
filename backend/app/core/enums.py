"""Shared domain enums matching SDS Section 3.5, openapi.yaml, and frontend TypeScript types."""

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


class OrganizationStatus(StrEnum):
    """An organization's place on the platform (docs/ISSUES.md #23). A request is
    PENDING until the platform Super Admin approves (ACTIVE) or rejects it."""

    PENDING = "PENDING"
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    REJECTED = "REJECTED"


class TokenPurpose(StrEnum):
    """Purpose of a persisted hashed token in auth_tokens (SDS Table 46)."""

    REFRESH = "REFRESH"
    PASSWORD_RESET = "PASSWORD_RESET"
    INVITATION = "INVITATION"


class AuditAction(StrEnum):
    """Audit event action names (FR-UM-16, openapi.yaml)."""

    ORGANIZATION_CREATED = "organization_created"
    LOGIN_SUCCEEDED = "login_succeeded"
    LOGIN_FAILED = "login_failed"
    LOGOUT = "logout"
    PASSWORD_RESET_REQUESTED = "password_reset_requested"
    PASSWORD_CHANGED = "password_changed"
    USER_INVITED = "user_invited"
    ROLE_CHANGED = "role_changed"
    USER_DEACTIVATED = "user_deactivated"
    USER_REACTIVATED = "user_reactivated"
    MEETING_DELETED = "meeting_deleted"  # UC-12
    USER_UPDATED = "user_updated"
    PASSWORD_LINK_ISSUED = "password_link_issued"
    SETTINGS_CHANGED = "settings_changed"
    # Platform model (docs/ISSUES.md #23)
    ORGANIZATION_REQUESTED = "organization_requested"
    ORGANIZATION_APPROVED = "organization_approved"
    ORGANIZATION_REJECTED = "organization_rejected"
    ORGANIZATION_SUSPENDED = "organization_suspended"
    ORGANIZATION_REACTIVATED = "organization_reactivated"
    RECORDING_UPLOADED = "recording_uploaded"


class MeetingLanguage(StrEnum):
    """Primary language setting for an organization or meeting (CON-04)."""

    EN = "en"
    UR = "ur"
    MIXED = "mixed"


class MeetingStatus(StrEnum):
    """Meeting lifecycle states (DD-12)."""

    SCHEDULED = "SCHEDULED"
    IN_PROGRESS = "IN_PROGRESS"
    ENDED = "ENDED"
    CANCELLED = "CANCELLED"


class RecordingSource(StrEnum):
    """Two OMIS recording input paths (SDS 2.1)."""

    LIVE = "LIVE"
    UPLOAD = "UPLOAD"


class ProcessingStatus(StrEnum):
    """Recording processing pipeline states (FR-MM-11, Figure 3)."""

    UPLOADED = "UPLOADED"
    RECORDED = "RECORDED"
    QUEUED = "QUEUED"
    TRANSCRIBING = "TRANSCRIBING"
    DIARIZING = "DIARIZING"
    AWAITING_SPEAKER_MAPPING = "AWAITING_SPEAKER_MAPPING"
    ANALYZING = "ANALYZING"
    READY = "READY"
    FAILED = "FAILED"


class JobStage(StrEnum):
    """Processing job stages (SDS Table 47)."""

    TRANSCRIBE_DIARIZE = "TRANSCRIBE_DIARIZE"
    ANALYZE = "ANALYZE"


class JobState(StrEnum):
    """Processing job execution states (SDS Table 47)."""

    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"


class AnalysisLanguage(StrEnum):
    """Generated summary language (FR-MA-11, SDS Table 48)."""

    EN = "en"
    UR = "ur"


class SourceItemType(StrEnum):
    """Item types linked to transcript segments via source_refs (DD-08)."""

    DECISION = "DECISION"
    RISK = "RISK"
    TASK = "TASK"


class TaskStatus(StrEnum):
    """Task lifecycle states (BR-09, Table 16)."""

    SUGGESTED = "SUGGESTED"
    APPROVED = "APPROVED"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    REJECTED = "REJECTED"


class TaskOrigin(StrEnum):
    """Origin of a task record (FR-TM-17)."""

    SYSTEM = "SYSTEM"
    MANUAL = "MANUAL"


class TaskAction(StrEnum):
    """Audit actions recorded in task_history (FR-TM-10, Table 49)."""

    CREATED = "CREATED"
    EDITED = "EDITED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    REASSIGNED = "REASSIGNED"
    STATUS_CHANGED = "STATUS_CHANGED"


class NotificationType(StrEnum):
    """Generic notification categories (FR-NT-01, FR-NT-04). Names as in openapi.yaml
    Notification.type (docs/ISSUES.md item 20; renamed in migration 0002)."""

    TASK_APPROVED = "TASK_APPROVED"
    MEETING_SCHEDULED = "MEETING_SCHEDULED"
    MEETING_CHANGED = "MEETING_CHANGED"
    MEETING_CANCELLED = "MEETING_CANCELLED"
    PROCESSING_FINISHED = "PROCESSING_FINISHED"
    REVIEW_WAITING = "REVIEW_WAITING"
