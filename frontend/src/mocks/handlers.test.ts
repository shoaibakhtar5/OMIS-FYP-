import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../api/auth'
import { callEndpoint } from '../api/client'
import { ENDPOINTS } from '../api/endpoints'
import { TASK_STATUS_LABELS, type TaskStatus } from '../types'
import { MOCK_MEETINGS, MOCK_TASKS, MOCK_TRANSCRIPTS } from './data'
import { mockSettings, resetMockData } from './handlers'
import { MOCK_ORG_ID } from './users'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('mock data', () => {
  const orgMeetings = MOCK_MEETINGS.filter((m) => m.orgId === MOCK_ORG_ID)

  it('has six meetings with both sources and different statuses', () => {
    expect(orgMeetings).toHaveLength(6)
    expect(new Set(orgMeetings.map((m) => m.source))).toEqual(new Set(['LIVE', 'UPLOAD']))
    expect(new Set(orgMeetings.map((m) => m.status)).size).toBeGreaterThanOrEqual(5)
  })

  it('has transcripts in English, Urdu and mixed', () => {
    const languages = Object.values(MOCK_TRANSCRIPTS).flatMap((s) => s.map((x) => x.language))
    expect(new Set(languages)).toEqual(new Set(['en', 'ur', 'mixed']))
  })

  it('uses user ids for live speakers and labels for uploads', () => {
    for (const [meetingId, segments] of Object.entries(MOCK_TRANSCRIPTS)) {
      const source = MOCK_MEETINGS.find((m) => m.id === meetingId)?.source
      for (const segment of segments) {
        if (source === 'LIVE') expect(segment.speakerUserId).toBeDefined()
        else expect(segment.speakerLabel).toMatch(/^SPEAKER_\d+$/)
      }
    }
  })

  it('has a task in every status', () => {
    const statuses = new Set(MOCK_TASKS.map((t) => t.status))
    for (const status of Object.keys(TASK_STATUS_LABELS) as TaskStatus[]) {
      expect(statuses).toContain(status)
    }
  })
})

describe('mock API rules', () => {
  it('only lets invited users join a live meeting', async () => {
    await login('marketing@omis.test', 'x')
    // m-4 is live but Usman (marketing) is not invited.
    await expect(
      callEndpoint(ENDPOINTS.joinMeeting, { params: { id: 'm-4' } }),
    ).rejects.toMatchObject({ status: 404 })
    await logout()
    await login('employee@omis.test', 'x')
    const join = await callEndpoint(ENDPOINTS.joinMeeting, { params: { id: 'm-4' } })
    expect(join.token).toContain('m-4')
  })

  it('refuses an upload without consent', async () => {
    await login('ceo@omis.test', 'x')
    const meeting = await callEndpoint(ENDPOINTS.scheduleMeeting, {
      input: {
        title: 'Recorded supplier call',
        agenda: '',
        scheduledStart: '2026-11-29T10:00:00+05:00',
        scheduledEnd: '2026-11-29T10:30:00+05:00',
        source: 'UPLOAD',
        language: 'en',
        participantIds: [],
      },
    })
    const file = new File(['audio'], 'call.mp3')
    await expect(
      callEndpoint(ENDPOINTS.uploadRecording, {
        params: { id: meeting.id },
        input: { file, consentConfirmed: false },
      }),
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
    await callEndpoint(ENDPOINTS.uploadRecording, {
      params: { id: meeting.id },
      input: { file, consentConfirmed: true },
    })
    const status = await callEndpoint(ENDPOINTS.getMeetingStatus, { params: { id: meeting.id } })
    expect(status.status).toBe('UPLOADED')
  })

  it('only maps speakers for uploads, then starts analysis', async () => {
    await login('ceo@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.getSpeakerMapping, { params: { id: 'm-1' } }),
    ).rejects.toMatchObject({ code: 'LIVE_MEETING' })

    await callEndpoint(ENDPOINTS.saveSpeakerMapping, {
      params: { id: 'm-2' },
      input: {
        mappings: [
          { label: 'SPEAKER_00', userId: 'u-ceo', markUnknown: false },
          { label: 'SPEAKER_01', userId: null, markUnknown: true },
          { label: 'SPEAKER_02', userId: 'u-mkt', markUnknown: false },
        ],
      },
    })
    const meeting = await callEndpoint(ENDPOINTS.getMeeting, { params: { id: 'm-2' } })
    expect(meeting.status).toBe('ANALYZING')
    const transcript = await callEndpoint(ENDPOINTS.getTranscript, { params: { id: 'm-2' } })
    expect(transcript.segments[0].speakerUserId).toBe('u-ceo')
  })

  it('gives HR counts only, and blocks other dashboards', async () => {
    await login('hr@omis.test', 'x')
    const summary = await callEndpoint(ENDPOINTS.getDashboard, { params: { role: 'hr' } })
    expect(Object.keys(summary).sort()).toEqual([
      'averageAttendanceRate',
      'byUser',
      'periodEnd',
      'periodStart',
      'totalMeetings',
    ])
    await expect(
      callEndpoint(ENDPOINTS.getDashboard, { params: { role: 'ceo' } }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('keeps the audit log for the Super Admin', async () => {
    await login('admin@omis.test', 'x')
    const page = await callEndpoint(ENDPOINTS.getAuditLog, { input: {} })
    expect(page.total).toBeGreaterThan(0)
    await logout()
    await login('ceo@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.getAuditLog)).rejects.toMatchObject({ status: 403 })
  })
})

describe('mock API: users', () => {
  it('blocks sign-in for invited and deactivated users', async () => {
    for (const email of ['areeba@omis.test', 'omar@omis.test']) {
      await expect(login(email, 'password1')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      })
    }
  })

  it('invites a new user and records it in the audit log', async () => {
    await login('admin@omis.test', 'password1')
    const created = await callEndpoint(ENDPOINTS.createUser, {
      input: { name: 'Zara Iqbal', email: 'zara@omis.test', role: 'EMPLOYEE', department: 'QA' },
    })
    expect(created).toMatchObject({ invitationPending: true, active: true, department: 'QA' })
    const log = await callEndpoint(ENDPOINTS.getAuditLog, { input: {} })
    expect(log.items[0]).toMatchObject({ action: 'user_invited', target: 'Zara Iqbal' })
  })

  it('deactivates and reactivates a user, but not yourself', async () => {
    await login('admin@omis.test', 'password1')
    const off = await callEndpoint(ENDPOINTS.deactivateUser, { params: { id: 'u-emp' } })
    expect(off.active).toBe(false)
    const on = await callEndpoint(ENDPOINTS.reactivateUser, { params: { id: 'u-emp' } })
    expect(on.active).toBe(true)
    await expect(
      callEndpoint(ENDPOINTS.deactivateUser, { params: { id: 'u-admin' } }),
    ).rejects.toMatchObject({ code: 'SELF_DEACTIVATION' })
  })

  it('filters the audit log by time', async () => {
    await login('admin@omis.test', 'password1')
    const recent = await callEndpoint(ENDPOINTS.getAuditLog, {
      input: { since: '2026-11-28T00:00:00+05:00' },
    })
    expect(recent.items.map((e) => e.action)).toEqual([
      'settings_changed',
      'login_succeeded',
      'recording_uploaded',
    ])
  })
})

describe('mock API: scheduling and cancelling', () => {
  const base = {
    title: 'Release checklist',
    agenda: '',
    source: 'LIVE' as const,
    language: 'en' as const,
    participantIds: ['u-emp'],
  }

  it('refuses a live meeting in the past', async () => {
    await login('pm@omis.test', 'password1')
    await expect(
      callEndpoint(ENDPOINTS.scheduleMeeting, {
        input: {
          ...base,
          scheduledStart: '2020-01-01T10:00:00+05:00',
          scheduledEnd: '2020-01-01T11:00:00+05:00',
        },
      }),
    ).rejects.toMatchObject({ code: 'PAST_DATE' })
  })

  it('explains why a live or ended meeting cannot be cancelled', async () => {
    await login('pm@omis.test', 'password1')
    await expect(
      callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-4' } }),
    ).rejects.toMatchObject({ message: 'This meeting is live. End it instead of cancelling it.' })
    await expect(
      callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-1' } }),
    ).rejects.toMatchObject({ message: /already taken place/ })
    const cancelled = await callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-5' } })
    expect(cancelled.status).toBe('CANCELLED')
  })
})
