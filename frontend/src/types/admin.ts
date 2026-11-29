import type { Id, ISODate, PageQuery } from './common'
import type { TranscriptLanguage } from './transcript'

/** One recorded system action, e.g. a sign-in or a role change. */
export interface AuditLogEntry {
  id: Id
  /** Null when the actor is unknown, e.g. a failed login. */
  actorId: Id | null
  /** Stable action name, e.g. "login_failed" or "role_changed". */
  action: string
  /** Readable name of what the action touched, e.g. a user's name or "Retention". */
  target: string
  at: ISODate
}

export interface AuditLogQuery extends PageQuery {
  actorId?: Id
  action?: string
  /** Only entries at or after this time, e.g. "the last 7 days". */
  since?: ISODate
}

/** Organization-wide settings, edited by the Super Admin. */
export interface OrgSettings {
  organizationName: string
  /**
   * Days a recording is kept after processing. Transcripts, summaries and
   * tasks are kept. 0 deletes the recording as soon as it is processed.
   */
  retentionDays: number
  /** Text shown before recording starts and before an upload. */
  consentText: string
  defaultLanguage: TranscriptLanguage
}
