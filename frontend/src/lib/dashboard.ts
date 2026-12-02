import type { Segment } from '../components/Charts/Charts'
import type { Meeting, TaskStatus } from '../types'
import { todayKarachi } from './tasks'

const DAY_MS = 24 * 60 * 60 * 1000
/** Pakistan time is UTC+5 all year (no daylight saving). */
const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000

/** Monday of the week that holds a "YYYY-MM-DD" date. */
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`)
  const fromMonday = (day.getUTCDay() + 6) % 7
  return new Date(day.getTime() - fromMonday * DAY_MS).toISOString().slice(0, 10)
}

const weekLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/**
 * Meetings held or planned per week, for the last `weeks` weeks up to the
 * current one. Cancelled meetings do not count. Weeks start on Monday,
 * Pakistan time.
 */
export function meetingsPerWeek(
  meetings: Pick<Meeting, 'scheduledStart' | 'status'>[],
  weeks = 8,
  today = todayKarachi(),
): { weekStart: string; label: string; count: number }[] {
  const current = Date.parse(`${weekStart(today)}T00:00:00Z`)
  const starts = Array.from({ length: weeks }, (_, i) =>
    new Date(current - (weeks - 1 - i) * 7 * DAY_MS).toISOString().slice(0, 10),
  )
  const counts = new Map(starts.map((s) => [s, 0]))
  for (const m of meetings) {
    if (m.status === 'CANCELLED') continue
    const key = weekStart(todayKarachi(new Date(m.scheduledStart)))
    if (counts.has(key)) counts.set(key, counts.get(key)! + 1)
  }
  return starts.map((s) => ({
    weekStart: s,
    label: weekLabel.format(new Date(`${s}T00:00:00Z`)),
    count: counts.get(s)!,
  }))
}

/**
 * The from/to filter (UTC) for the weeks that meetingsPerWeek counts: from
 * Monday 00:00 of the first week to Monday 00:00 after the current week,
 * Pakistan time. The dashboard asks the server only for these meetings.
 */
export function meetingsPerWeekRange(
  weeks = 8,
  today = todayKarachi(),
): { from: string; to: string } {
  const current = Date.parse(`${weekStart(today)}T00:00:00Z`)
  const toKarachiMidnight = (utcMidnight: number) =>
    new Date(utcMidnight - KARACHI_OFFSET_MS).toISOString()
  return {
    from: toKarachiMidnight(current - (weeks - 1) * 7 * DAY_MS),
    to: toKarachiMidnight(current + 7 * DAY_MS),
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
