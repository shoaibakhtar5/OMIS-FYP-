import { describe, expect, it } from 'vitest'
import { countStatuses, decisionRange, greeting, taskStatusSegments } from './dashboard'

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

describe('decisionRange', () => {
  it('covers whole days in Pakistan time, the last day included', () => {
    expect(decisionRange('2026-11-01', '2026-11-30')).toEqual({
      from: '2026-10-31T19:00:00.000Z', // 1 Nov, 00:00 in Karachi
      to: '2026-11-30T19:00:00.000Z', // 1 Dec, 00:00 in Karachi
    })
  })

  it('leaves an end open when its date is empty', () => {
    expect(decisionRange('', '2026-11-30')).toEqual({
      from: undefined,
      to: '2026-11-30T19:00:00.000Z',
    })
    expect(decisionRange('', '')).toEqual({ from: undefined, to: undefined })
  })
})
