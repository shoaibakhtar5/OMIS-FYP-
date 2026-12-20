import type { Id, ISODate } from './common'

/** Keyword search (Extended, UC-21). */
export type SearchResultType = 'MEETING' | 'DECISION' | 'RISK' | 'TASK' | 'TRANSCRIPT'

export interface SearchQuery {
  /** At least two characters. */
  q: string
  from?: ISODate
  to?: ISODate
  type?: SearchResultType
  /** Only meetings this person organized or was invited to (FR-OM-05). Not sent by the UI yet. */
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
