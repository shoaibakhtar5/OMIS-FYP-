import { describe, expect, it } from 'vitest'
import {
  countStatuses,
  greeting,
  meetingsPerWeek,
  taskStatusSegments,
  weekStart,
} from './dashboard'

describe('weekStart', () => {
  it('finds the Monday of the week', () => {
    expect(weekStart('2026-11-29')).toBe('2026-11-23') // Sunday
    expect(weekStart('2026-11-23')).toBe('2026-11-23') // Monday
    expect(weekStart('2026-12-01')).toBe('2026-11-30')
  })
})

describe('meetingsPerWeek', () => {
  const meetings = [
    { scheduledStart: '2026-11-24T05:00:00Z', status: 'ENDED' as const },
    { scheduledStart: '2026-11-26T10:30:00Z', status: 'ENDED' as const },
    { scheduledStart: '2026-11-27T05:00:00Z', status: 'CANCELLED' as const },
    { scheduledStart: '2026-11-17T05:00:00Z', status: 'ENDED' as const },
    { scheduledStart: '2025-01-01T05:00:00Z', status: 'ENDED' as const },
  ]

  it('counts meetings per week and skips cancelled ones', () => {
    const weeks = meetingsPerWeek(meetings, 3, '2026-11-29')
    expect(weeks).toEqual([
      { weekStart: '2026-11-09', label: '9 Nov', count: 0 },
      { weekStart: '2026-11-16', label: '16 Nov', count: 1 },
      { weekStart: '2026-11-23', label: '23 Nov', count: 2 },
    ])
  })

  it('uses Pakistan time to place a meeting in its week', () => {
    // Sunday 20:00 UTC is already Monday in Pakistan.
    const late = [{ scheduledStart: '2026-11-22T20:00:00Z', status: 'SCHEDULED' as const }]
    expect(meetingsPerWeek(late, 2, '2026-11-29').map((w) => w.count)).toEqual([0, 1])
  })
})

describe('task status chart', () => {
  it('keeps the colour order fixed and fills missing statuses with 0', () => {
    const segments = taskStatusSegments(
      countStatuses([{ status: 'APPROVED' }, { status: 'APPROVED' }, { status: 'COMPLETED' }]),
    )
    expect(segments.map((s) => [s.label, s.value, s.color])).toEqual([
      ['Suggested', 0, 'var(--chart-1)'],
      ['Approved', 2, 'var(--chart-2)'],
      ['In progress', 0, 'var(--chart-3)'],
      ['Completed', 1, 'var(--chart-4)'],
    ])
  })
})

describe('greeting', () => {
  it('follows the time of day in Pakistan', () => {
    expect(greeting(new Date('2026-11-29T03:00:00Z'))).toBe('Good morning') // 08:00
    expect(greeting(new Date('2026-11-29T09:00:00Z'))).toBe('Good afternoon') // 14:00
    expect(greeting(new Date('2026-11-29T14:00:00Z'))).toBe('Good evening') // 19:00
  })
})
