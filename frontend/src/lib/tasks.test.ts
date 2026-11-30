import { describe, expect, it } from 'vitest'
import { canTransition, TASK_STATUS_LABELS, type TaskStatus } from '../types'
import { assigneeActions, dueState, formatDue, todayKarachi } from './tasks'

const STATUSES = Object.keys(TASK_STATUS_LABELS) as TaskStatus[]

describe('assigneeActions', () => {
  it('offers only changes that canTransition allows', () => {
    for (const from of STATUSES) {
      for (const action of assigneeActions(from)) {
        expect(canTransition(from, action.to)).toBe(true)
      }
    }
  })

  it('names the actions like the wireframe', () => {
    expect(assigneeActions('APPROVED')).toEqual([
      { to: 'IN_PROGRESS', label: 'Start' },
      { to: 'COMPLETED', label: 'Complete' },
    ])
    expect(assigneeActions('IN_PROGRESS')).toEqual([{ to: 'COMPLETED', label: 'Complete' }])
    expect(assigneeActions('COMPLETED')).toEqual([{ to: 'IN_PROGRESS', label: 'Reopen' }])
  })

  it('offers nothing for suggested or rejected tasks', () => {
    expect(assigneeActions('SUGGESTED')).toEqual([])
    expect(assigneeActions('REJECTED')).toEqual([])
  })
})

describe('dueState', () => {
  const today = '2026-11-29'
  it('marks passed dates as overdue unless completed', () => {
    expect(dueState('2026-11-26', 'IN_PROGRESS', today)).toBe('overdue')
    expect(dueState('2026-11-26', 'COMPLETED', today)).toBe('none')
  })

  it('marks today and the next two days as soon', () => {
    expect(dueState('2026-11-29', 'APPROVED', today)).toBe('soon')
    expect(dueState('2026-12-01', 'APPROVED', today)).toBe('soon')
    expect(dueState('2026-12-02', 'APPROVED', today)).toBe('later')
    expect(dueState(null, 'APPROVED', today)).toBe('none')
  })
})

describe('dates', () => {
  it('formats a due date and finds today in Pakistan time', () => {
    expect(formatDue('2026-11-26')).toBe('Thu 26 Nov')
    // 20:00 UTC is already the next day in Pakistan (UTC+5).
    expect(todayKarachi(new Date('2026-11-29T20:00:00Z'))).toBe('2026-11-30')
  })
})
