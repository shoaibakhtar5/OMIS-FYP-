import { describe, expect, it } from 'vitest'
import type { Notification } from '../types'
import { newestFirst, notificationTarget } from './notifications'

function note(
  type: Notification['type'],
  meetingId: string | null,
  createdAt = '2026-11-25T09:00:00Z',
) {
  return { id: `${type}-${createdAt}`, type, message: 'x', meetingId, readAt: null, createdAt }
}

describe('notification targets (SC-14)', () => {
  it('sends task notifications to the task screens', () => {
    expect(notificationTarget(note('TASK_APPROVED', 'm-1'))).toBe('/tasks/mine')
    expect(notificationTarget(note('REVIEW_WAITING', 'm-1'))).toBe('/tasks/review')
  })

  it('sends meeting notifications to the meeting', () => {
    for (const type of [
      'MEETING_SCHEDULED',
      'MEETING_CHANGED',
      'MEETING_CANCELLED',
      'PROCESSING_FINISHED',
    ] as const) {
      expect(notificationTarget(note(type, 'm-3'))).toBe('/meetings/m-3')
    }
    expect(notificationTarget(note('MEETING_CHANGED', null))).toBe('/meetings')
  })

  it('sorts newest first', () => {
    const old = note('TASK_APPROVED', null, '2026-11-20T09:00:00Z')
    const recent = note('REVIEW_WAITING', null, '2026-11-28T09:00:00Z')
    expect(newestFirst([old, recent]).map((n) => n.createdAt)).toEqual([
      recent.createdAt,
      old.createdAt,
    ])
  })
})
