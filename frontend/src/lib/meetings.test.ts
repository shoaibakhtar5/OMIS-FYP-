import { describe, expect, it } from 'vitest'
import {
  formatMeetingDate,
  isoToKarachi,
  karachiToIso,
  monthKey,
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
