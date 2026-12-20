import type { Segment } from '../components/Charts/Charts'
import type { MeetingSummary, TaskStatus } from '../types'
import { karachiToIso, meetingBadge, processingLabel } from './meetings'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The from/to filter (UTC) of the CEO's decisions widget for "YYYY-MM-DD"
 * dates in Pakistan time: from the start of the first day to the start of
 * the day after the last. An empty date leaves that end open.
 */
export function decisionRange(from: string, to: string): { from?: string; to?: string } {
  return {
    from: from ? karachiToIso(from, '00:00') : undefined,
    to: to ? new Date(Date.parse(karachiToIso(to, '00:00')) + DAY_MS).toISOString() : undefined,
  }
}

/** Parts of the "tasks by status" bar, in the fixed chart colour order. */
export function taskStatusSegments(counts: Partial<Record<TaskStatus, number>>): Segment[] {
  return [
    { label: 'Suggested', value: counts.SUGGESTED ?? 0, color: 'var(--chart-1)' },
    { label: 'Approved', value: counts.APPROVED ?? 0, color: 'var(--chart-2)' },
    { label: 'In progress', value: counts.IN_PROGRESS ?? 0, color: 'var(--chart-3)' },
    { label: 'Completed', value: counts.COMPLETED ?? 0, color: 'var(--chart-4)' },
  ]
}

export function countStatuses(
  tasks: { status: TaskStatus }[],
): Partial<Record<TaskStatus, number>> {
  const counts: Partial<Record<TaskStatus, number>> = {}
  for (const t of tasks) counts[t.status] = (counts[t.status] ?? 0) + 1
  return counts
}

/** "Good morning" before noon, "Good afternoon" before 17:00, else "Good evening" (Pakistan time). */
export function greeting(now = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Karachi',
    }).format(now),
  )
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

/** The badge of a meeting: its processing step once it has a recording. */
export function meetingStatus(m: MeetingSummary) {
  return m.processingStatus
    ? processingLabel({
        status: m.status,
        recording: { id: '', source: 'LIVE', status: m.processingStatus, failedStage: null },
      })
    : meetingBadge(m.status)
}
