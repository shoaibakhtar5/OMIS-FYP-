import type { SearchResult } from '../types'
import { karachiToIso } from './meetings'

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

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The from/to filter of EP-36 for two "YYYY-MM-DD" dates picked in Pakistan
 * time. "to" includes that whole day, so it becomes the next midnight.
 */
export function searchDates(from: string, to: string): { from?: string; to?: string } {
  return {
    ...(from ? { from: karachiToIso(from, '00:00') } : {}),
    ...(to
      ? { to: new Date(new Date(karachiToIso(to, '00:00')).getTime() + DAY_MS).toISOString() }
      : {}),
  }
}
