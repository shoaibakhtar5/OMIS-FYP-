import type { Id, ISODate } from './common'

/** Keyword search (Extended, UC-21). */
export type SearchResultType = 'MEETING' | 'DECISION' | 'RISK' | 'TASK' | 'TRANSCRIPT'

export interface SearchQuery {
  /** At least two characters. */
  q: string
  from?: ISODate
  to?: ISODate
  type?: SearchResultType
  /** Not in EP-36 yet: proposed to Member B (docs/ISSUES.md). Not sent by the UI. */
  participantId?: Id
}

export interface SearchResult {
  type: SearchResultType
  id: Id
  meetingId: Id
  meetingTitle: string
  meetingDate: ISODate
  /** Short text around the match. */
  excerpt: string
}
