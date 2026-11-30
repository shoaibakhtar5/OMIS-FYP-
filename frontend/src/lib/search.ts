import type { SearchResult } from '../types'

/** Where a result opens: the matching tab of the meeting record. */
export function resultLink(result: SearchResult): string {
  const base = `/meetings/${result.meetingId}`
  switch (result.type) {
    case 'MEETING':
      return base
    case 'TASK':
      return `${base}?tab=tasks`
    case 'DECISION':
      return `${base}?tab=decisions`
    case 'RISK':
      return `${base}?tab=risks`
    case 'TRANSCRIPT':
      return `${base}?tab=transcript&segment=${result.id}`
  }
}
