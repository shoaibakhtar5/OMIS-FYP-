import type { Id, ISODate, PageQuery } from './common'
import type { TranscriptLanguage } from './transcript'

/**
 * One security-relevant event (FR-UM-16, table audit_events). Append-only.
 * Action names follow the wireframes, e.g. "login_failed", "role_changed".
 */
export interface AuditEvent {
  id: Id
  /** Null for the system or an unknown actor (a failed login). */
  actorId: Id | null
  actorName: string | null
  action: string
  objectType: string
  objectId: Id | null
  /** Readable name of the object, e.g. a user's name or "Retention". */
  objectLabel: string
  createdAt: ISODate
}

export interface AuditEventQuery extends PageQuery {
  from?: ISODate
  to?: ISODate
  actorId?: Id
  action?: string
}

/** Retention range in days (FR-UM-15, BR-16). 0 deletes right after processing. */
export const RETENTION_MIN_DAYS = 0
export const RETENTION_MAX_DAYS = 365

/** Organization settings (UC-06), edited by the Super Admin. */
export interface OrgSettings {
  organizationName: string
  /** Days recording files are kept after processing (0 to 365). */
  retentionDays: number
  defaultLanguage: TranscriptLanguage
  /** Time zone for showing dates (UI-08). Default Asia/Karachi. */
  timeZone: string
  /**
   * Extra text shown with the recording notice and before an upload.
   * Not in the SRS data model; kept from the A-02 brief.
   */
  consentText: string
}
