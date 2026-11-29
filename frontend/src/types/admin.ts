import type { Id, ISODate, PageQuery } from './common'
import type { TranscriptLanguage } from './transcript'

/** One recorded system action, e.g. a sign-in or a role change. */
export interface AuditLogEntry {
  id: Id
  actorId: Id
  /** Stable action name, e.g. "USER_CREATED" or "TASK_APPROVED". */
  action: string
  /** What the action touched, e.g. "user:u-emp". */
  target: string
  at: ISODate
}

export interface AuditLogQuery extends PageQuery {
  actorId?: Id
  action?: string
}

/** Organization-wide settings, edited by the Super Admin. */
export interface OrgSettings {
  /** Days recordings and transcripts are kept before deletion. */
  retentionDays: number
  /** Text shown before recording starts and before an upload. */
  consentText: string
  defaultLanguage: TranscriptLanguage
}
