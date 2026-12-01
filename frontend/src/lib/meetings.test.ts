import { describe, expect, it } from 'vitest'
import {
  cancelRule,
  formatMeetingDate,
  isoToKarachi,
  karachiToIso,
  monthKey,
  monthRange,
  processingLabel,
  relationTo,
} from './meetings'

describe('processingLabel', () => {
  it('uses the recording status when there is a recording', () => {
    expect(
      processingLabel({
        status: 'ENDED',
        recording: {
          id: 'r',
          source: 'UPLOAD',
          status: 'AWAITING_SPEAKER_MAPPING',
          failedStage: null,
        },
      }),
    ).toMatchObject({ label: 'Awaiting speaker mapping', tone: 'warning', badge: true })
  })

  it.each([
    ['SCHEDULED', 'Not started'],
    ['IN_PROGRESS', 'Recording'],
    ['CANCELLED', 'None'],
    ['ENDED', 'No recording'],
  ] as const)('shows %s without a recording as "%s"', (status, label) => {
    expect(processingLabel({ status, recording: null })).toMatchObject({ label, badge: false })
  })
})

describe('dates in Pakistan time (UI-08)', () => {
  it('formats like the wireframes', () => {
    expect(formatMeetingDate('2026-11-24T05:00:00Z')).toBe('Tue 24 Nov · 10:00')
  })

  it('puts a late-evening UTC time in the next day and month', () => {
    expect(monthKey('2026-11-30T20:00:00Z')).toBe('2026-12')
  })

  it('gives the start and end of a month in Pakistan time for list filters', () => {
    expect(monthRange('2026-11')).toEqual({
      from: '2026-10-31T19:00:00.000Z',
      to: '2026-11-30T19:00:00.000Z',
    })
    expect(monthRange('2026-12').to).toBe('2026-12-31T19:00:00.000Z')
  })
})

describe('relationTo', () => {
  const meeting = {
    organizer: { id: 'u-pm', name: 'Bilal' },
    participants: [{ id: 'u-emp', name: 'Hamza' }],
  }

  it('tells the organizer from an invited participant', () => {
    expect(relationTo(meeting, 'u-pm')).toEqual({ isOrganizer: true, isInvited: true })
    expect(relationTo(meeting, 'u-emp')).toEqual({ isOrganizer: false, isInvited: true })
    expect(relationTo(meeting, 'u-hr')).toEqual({ isOrganizer: false, isInvited: false })
  })
})

describe('Pakistan time in forms', () => {
  it('turns a Pakistan date and time into UTC and back', () => {
    const iso = karachiToIso('2026-12-02', '14:00')
    expect(iso).toBe('2026-12-02T09:00:00.000Z')
    expect(isoToKarachi(iso)).toEqual({ date: '2026-12-02', time: '14:00' })
  })
})

describe('cancelRule', () => {
  const organizer = { id: 'u-pm', name: 'Bilal Ahmed' }
  const base = { organizer, recording: null }

  it('lets the organizer cancel a scheduled meeting', () => {
    expect(cancelRule({ ...base, status: 'SCHEDULED' }, 'u-pm')).toEqual({ allowed: true })
  })

  it('blocks anyone except the organizer', () => {
    expect(cancelRule({ ...base, status: 'SCHEDULED' }, 'u-ceo')).toEqual({
      allowed: false,
      reason: 'Only the organizer can cancel this meeting.',
    })
  })

  it('blocks a live meeting and says to end it instead', () => {
    const rule = cancelRule({ ...base, status: 'IN_PROGRESS' }, 'u-pm')
    expect(rule.allowed).toBe(false)
    expect(!rule.allowed && rule.reason).toMatch(/live\. End it from the meeting room/)
  })

  it('blocks an ended meeting or one with a recording', () => {
    const ended = cancelRule({ ...base, status: 'ENDED' }, 'u-pm')
    expect(!ended.allowed && ended.reason).toMatch(/already taken place/)
    const recorded = cancelRule(
      {
        ...base,
        status: 'SCHEDULED',
        recording: { id: 'r-9', source: 'UPLOAD', status: 'QUEUED' } as never,
      },
      'u-pm',
    )
    expect(recorded.allowed).toBe(false)
  })

  it('blocks a meeting that is already cancelled', () => {
    expect(cancelRule({ ...base, status: 'CANCELLED' }, 'u-pm')).toEqual({
      allowed: false,
      reason: 'This meeting is already cancelled.',
    })
  })
})
