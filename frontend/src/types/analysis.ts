import type { Id, ISODate } from './common'

export type RiskSeverity = 'LOW' | 'MEDIUM' | 'HIGH'

export interface Decision {
  id: Id
  text: string
  /** Transcript segments the decision was taken from (evidence). */
  segmentIds: Id[]
}

export interface Risk {
  id: Id
  text: string
  severity: RiskSeverity
}

/** Result of the analysis step. Action items are returned as tasks. */
export interface MeetingAnalysis {
  meetingId: Id
  summary: string
  decisions: Decision[]
  risks: Risk[]
  generatedAt: ISODate
}
