import type { Id, ISODate } from './common'

/** A decision found in the meeting, linked to its source passages (FR-MA-03). */
export interface Decision {
  id: Id
  statement: string
  sourceSegmentIds: Id[]
}

/** A risk raised in the meeting (FR-MA-04). */
export interface Risk {
  id: Id
  description: string
  /** Who raised it, when known: a participant's name or a speaker label. */
  raisedBy: string | null
  sourceSegmentIds: Id[]
}

/**
 * The current analysis run of a meeting (table analysis_results). Action
 * items become suggested tasks. Everything here comes from the analysis worker and is
 * labelled as machine output in the UI (UI-04).
 */
export interface MeetingAnalysis {
  meetingId: Id
  runNumber: number
  summary: string
  /** Language the summary is written in. */
  language: 'en' | 'ur'
  decisions: Decision[]
  risks: Risk[]
  modelName: string
  modelVersion: string
  promptVersion: string
  createdAt: ISODate
}
