import type { BadgeTone } from '../components/Badge/Badge'
import { TASK_STATUS_LABELS, TASK_TRANSITIONS, type DateOnly, type TaskStatus } from '../types'

const TASK_TONE: Record<TaskStatus, BadgeTone> = {
  SUGGESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  IN_PROGRESS: 'info',
  COMPLETED: 'neutral',
}

export function taskBadge(status: TaskStatus): { label: string; tone: BadgeTone } {
  return { label: TASK_STATUS_LABELS[status], tone: TASK_TONE[status] }
}

/** Today in Pakistan time as "YYYY-MM-DD" (UI-08). */
export function todayKarachi(now = new Date()): DateOnly {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(now)
}

export type DueState = 'overdue' | 'soon' | 'later' | 'none'

/**
 * How urgent a due date is. Overdue: the date has passed and the task is
 * not completed (FR-TM-15). Soon: due today or within the next two days.
 */
export function dueState(
  dueDate: DateOnly | null,
  status: TaskStatus,
  today: DateOnly = todayKarachi(),
): DueState {
  if (!dueDate || status === 'COMPLETED' || status === 'REJECTED') return 'none'
  if (dueDate < today) return 'overdue'
  const days = (Date.parse(dueDate) - Date.parse(today)) / (24 * 60 * 60 * 1000)
  return days <= 2 ? 'soon' : 'later'
}

const dueFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** "2026-11-26" -> "Thu 26 Nov". */
export function formatDue(dueDate: DateOnly): string {
  return dueFormat.format(new Date(`${dueDate}T00:00:00Z`)).replace(',', '')
}

/** Button text for a status change the assignee may make (SRS Table 16). */
const ACTION_LABELS: Partial<Record<TaskStatus, Partial<Record<TaskStatus, string>>>> = {
  APPROVED: { IN_PROGRESS: 'Start', COMPLETED: 'Complete' },
  IN_PROGRESS: { COMPLETED: 'Complete' },
  COMPLETED: { IN_PROGRESS: 'Reopen' },
}

/**
 * The status changes the assignee can make from a status. Built from
 * TASK_TRANSITIONS, so the screen never offers a change the rules forbid.
 * Approving and rejecting belong to the reviewer, not the assignee.
 */
export function assigneeActions(status: TaskStatus): { to: TaskStatus; label: string }[] {
  if (status === 'SUGGESTED') return []
  return TASK_TRANSITIONS[status].map((to) => ({
    to,
    label: ACTION_LABELS[status]?.[to] ?? TASK_STATUS_LABELS[to],
  }))
}
