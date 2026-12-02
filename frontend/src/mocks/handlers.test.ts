import { beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../api/auth'
import { callEndpoint } from '../api/client'
import { ENDPOINTS } from '../api/endpoints'
import { updateProfile } from '../api/users'
import { TASK_STATUS_LABELS, type TaskStatus } from '../types'
import { MOCK_MEETINGS, MOCK_RECORDINGS, MOCK_TASKS, MOCK_TRANSCRIPTS } from './data'
import { mockSettings, resetMockData } from './handlers'
import { MOCK_ORG_ID, MOCK_WRONG_PASSWORD } from './users'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

const inAnHour = () => new Date(Date.now() + 60 * 60_000).toISOString()

describe('mock data', () => {
  const orgMeetings = MOCK_MEETINGS.filter((m) => m.orgId === MOCK_ORG_ID)

  it('has meetings in every meeting status and both recording sources', () => {
    expect(new Set(orgMeetings.map((m) => m.status))).toEqual(
      new Set(['SCHEDULED', 'IN_PROGRESS', 'ENDED', 'CANCELLED']),
    )
    expect(new Set(MOCK_RECORDINGS.map((r) => r.source))).toEqual(new Set(['LIVE', 'UPLOAD']))
  })

  it('has transcripts in English, Urdu and mixed', () => {
    const languages = Object.values(MOCK_TRANSCRIPTS).flatMap((s) => s.map((x) => x.language))
    expect(new Set(languages)).toEqual(new Set(['en', 'ur', 'mixed']))
  })

  it('uses user ids for live speakers and labels for uploads (BR-19)', () => {
    for (const [meetingId, segments] of Object.entries(MOCK_TRANSCRIPTS)) {
      const source = MOCK_RECORDINGS.find((r) => r.meetingId === meetingId)?.source
      for (const segment of segments) {
        if (source === 'LIVE') expect(segment.speakerUserId).toBeTruthy()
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

describe('mock API: scheduling and cancelling (UC-07, UC-08)', () => {
  const base = { title: 'Release checklist', expectedMinutes: 45, language: 'en' as const }

  it('refuses a date in the past and a meeting without other participants', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.scheduleMeeting, {
        input: { ...base, scheduledStart: '2020-01-01T05:00:00Z', participantIds: ['u-emp'] },
      }),
    ).rejects.toMatchObject({ code: 'PAST_DATE' })
    await expect(
      callEndpoint(ENDPOINTS.scheduleMeeting, {
        input: { ...base, scheduledStart: inAnHour(), participantIds: ['u-pm'] },
      }),
    ).rejects.toMatchObject({ code: 'NO_PARTICIPANTS' })
  })

  it('refuses the Super Admin and inactive users as participants, like the server', async () => {
    await login('pm@omis.test', 'x')
    for (const id of ['u-admin', 'u-omar', 'u-nobody']) {
      await expect(
        callEndpoint(ENDPOINTS.scheduleMeeting, {
          input: { ...base, scheduledStart: inAnHour(), participantIds: ['u-emp', id] },
        }),
        id,
      ).rejects.toMatchObject({ status: 400, code: 'INVALID_PARTICIPANT' })
    }
    await expect(
      callEndpoint(ENDPOINTS.updateMeeting, {
        params: { id: 'm-5' },
        input: { participantIds: ['u-admin'] },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT' })
  })

  it('lets HR schedule a meeting (BR-15) with a join link', async () => {
    await login('hr@omis.test', 'x')
    const meeting = await callEndpoint(ENDPOINTS.scheduleMeeting, {
      input: { ...base, scheduledStart: inAnHour(), participantIds: ['u-emp'] },
    })
    expect(meeting).toMatchObject({
      status: 'SCHEDULED',
      organizer: { id: 'u-hr' },
      recording: null,
    })
    expect(meeting.joinLink).toBe(`/meetings/${meeting.id}/join`)
  })

  it('explains why a live or ended meeting cannot be cancelled', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-4' } }),
    ).rejects.toMatchObject({ message: /live/ })
    await expect(
      callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-1' } }),
    ).rejects.toMatchObject({ message: /already taken place/ })
    const cancelled = await callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-5' } })
    expect(cancelled.status).toBe('CANCELLED')
  })

  it('lets only the organizer cancel', async () => {
    await login('employee@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-5' } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('mock API: uploads (UC-10)', () => {
  const file = { fileName: 'debrief.m4a', sizeBytes: 12 * 1024 * 1024, format: 'm4a' as const }

  it('refuses an upload without consent (BR-05)', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.createUploadSession, {
        params: { id: 'm-9' },
        input: { ...file, consentConfirmed: false },
      }),
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
  })

  it('takes the file in chunks, then queues it and moves through the upload path', async () => {
    await login('pm@omis.test', 'x')
    const session = await callEndpoint(ENDPOINTS.createUploadSession, {
      params: { id: 'm-9' },
      input: { ...file, consentConfirmed: true },
    })
    expect(session.totalChunks).toBe(3)
    for (let n = 0; n < session.totalChunks; n++) {
      await callEndpoint(ENDPOINTS.uploadChunk, {
        params: { id: session.recordingId, n: String(n) },
        input: new Blob(['x']),
      })
    }
    const done = await callEndpoint(ENDPOINTS.completeUpload, {
      params: { id: session.recordingId },
    })
    expect(done.status).toBe('QUEUED')

    const seen: string[] = []
    for (let i = 0; i < 6; i++) {
      const s = await callEndpoint(ENDPOINTS.getRecordingStatus, {
        params: { id: session.recordingId },
      })
      seen.push(s.status)
    }
    expect(seen).toEqual([
      'QUEUED',
      'TRANSCRIBING',
      'DIARIZING',
      'AWAITING_SPEAKER_MAPPING',
      'AWAITING_SPEAKER_MAPPING',
      'AWAITING_SPEAKER_MAPPING',
    ])
  })

  it('refuses an unfinished upload and an unsupported format', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.createUploadSession, {
        params: { id: 'm-9' },
        input: { ...file, format: 'flac' as never, consentConfirmed: true },
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' })
    const session = await callEndpoint(ENDPOINTS.createUploadSession, {
      params: { id: 'm-9' },
      input: { ...file, consentConfirmed: true },
    })
    await expect(
      callEndpoint(ENDPOINTS.completeUpload, { params: { id: session.recordingId } }),
    ).rejects.toMatchObject({ code: 'INCOMPLETE_UPLOAD' })
  })
})

describe('mock API: speaker mapping (UC-14)', () => {
  it('only maps speakers for uploads, then starts analysis', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.listSpeakers, { params: { id: 'm-1' } }),
    ).rejects.toMatchObject({ code: 'LIVE_MEETING' })
    await logout()

    await login('ceo@omis.test', 'x')
    const speakers = await callEndpoint(ENDPOINTS.listSpeakers, { params: { id: 'm-2' } })
    expect(speakers.map((s) => s.label)).toEqual(['SPEAKER_00', 'SPEAKER_01', 'SPEAKER_02'])
    const status = await callEndpoint(ENDPOINTS.saveSpeakerMapping, {
      params: { id: 'm-2' },
      input: {
        mappings: [
          { label: 'SPEAKER_00', userId: 'u-ceo' },
          { label: 'SPEAKER_01', userId: null },
          { label: 'SPEAKER_02', userId: 'u-mkt' },
        ],
      },
    })
    expect(status.status).toBe('ANALYZING')
    const transcript = await callEndpoint(ENDPOINTS.getTranscript, { params: { id: 'm-2' } })
    expect(transcript.items[0].speakerUserId).toBe('u-ceo')
  })
})

describe('mock API: live meetings (UC-09, UC-23, UC-24)', () => {
  it('lets the host start a meeting after acknowledging the notice', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.startMeeting, {
        params: { id: 'm-10' },
        input: { noticeAcknowledged: false },
      }),
    ).rejects.toMatchObject({ code: 'NOTICE_REQUIRED' })
    const token = await callEndpoint(ENDPOINTS.startMeeting, {
      params: { id: 'm-10' },
      input: { noticeAcknowledged: true },
    })
    expect(token.token).toContain('m-10')
    expect((await callEndpoint(ENDPOINTS.getMeeting, { params: { id: 'm-10' } })).status).toBe(
      'IN_PROGRESS',
    )
  })

  it('refuses to start a meeting before its time', async () => {
    // The demo data's "today" is 29 November 2026; m-5 is on 2 December.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-29T07:00:00Z'))
    try {
      await login('pm@omis.test', 'x')
      await expect(
        callEndpoint(ENDPOINTS.startMeeting, {
          params: { id: 'm-5' },
          input: { noticeAcknowledged: true },
        }),
      ).rejects.toMatchObject({ code: 'TOO_EARLY' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('explains why a participant cannot join', async () => {
    await login('employee@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.issueJoinToken, {
        params: { id: 'm-5' },
        input: { noticeAcknowledged: true },
      }),
    ).rejects.toMatchObject({ code: 'NOT_STARTED' })
    await expect(
      callEndpoint(ENDPOINTS.issueJoinToken, {
        params: { id: 'm-1' },
        input: { noticeAcknowledged: true },
      }),
    ).rejects.toMatchObject({ code: 'MEETING_ENDED' })
    const token = await callEndpoint(ENDPOINTS.issueJoinToken, {
      params: { id: 'm-4' },
      input: { noticeAcknowledged: true, listener: true },
    })
    expect(token.listener).toBe(true)
  })

  it('refuses someone who is not invited (BR-17)', async () => {
    await login('ceo@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.issueJoinToken, {
        params: { id: 'm-4' },
        input: { noticeAcknowledged: true },
      }),
    ).rejects.toMatchObject({ code: 'NOT_INVITED' })
  })

  it('ends a meeting and starts processing on the live path', async () => {
    await login('pm@omis.test', 'x')
    const ended = await callEndpoint(ENDPOINTS.endMeeting, { params: { id: 'm-4' } })
    expect(ended).toMatchObject({ source: 'LIVE', status: 'RECORDED' })
    const seen: string[] = []
    for (let i = 0; i < 6; i++) {
      seen.push(
        (await callEndpoint(ENDPOINTS.getRecordingStatus, { params: { id: ended.recordingId } }))
          .status,
      )
    }
    expect(seen).toEqual(['RECORDED', 'QUEUED', 'TRANSCRIBING', 'ANALYZING', 'READY', 'READY'])
  })
})

describe('mock API: users and administration (UC-04, UC-05, UC-06)', () => {
  it('invites a user with a one-time link and records it in the audit log', async () => {
    await login('admin@omis.test', 'x')
    const created = await callEndpoint(ENDPOINTS.createUser, {
      input: { name: 'Zara Iqbal', email: 'zara@omis.test', role: 'EMPLOYEE', department: 'QA' },
    })
    expect(created.user).toMatchObject({ status: 'INVITED', department: 'QA' })
    expect(created.passwordLink.link).toContain('/reset-password?token=')
    const log = await callEndpoint(ENDPOINTS.listAuditEvents, { input: {} })
    expect(log.items[0]).toMatchObject({ action: 'user_invited', objectLabel: 'Zara Iqbal' })
  })

  it('activates an invited user once a password is set from the link', async () => {
    await login('admin@omis.test', 'x')
    const link = await callEndpoint(ENDPOINTS.issuePasswordLink, { params: { id: 'u-areeba' } })
    const token = new URLSearchParams(link.link!.split('?')[1]).get('token')!
    await logout()
    await callEndpoint(ENDPOINTS.confirmPasswordReset, { input: { token, password: 'abcdefg1' } })
    expect((await login('areeba@omis.test', 'abcdefg1')).status).toBe('ACTIVE')
    await expect(
      callEndpoint(ENDPOINTS.confirmPasswordReset, { input: { token, password: 'abcdefg1' } }),
    ).rejects.toMatchObject({ code: 'LINK_INVALID' })
  })

  it('keeps at least one active Super Admin (UC-05 1.a)', async () => {
    await login('admin@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.updateUser, {
        params: { id: 'u-admin' },
        input: { status: 'DEACTIVATED' },
      }),
    ).rejects.toMatchObject({ code: 'LAST_SUPER_ADMIN' })
    await expect(
      callEndpoint(ENDPOINTS.updateUser, { params: { id: 'u-admin' }, input: { role: 'CEO' } }),
    ).rejects.toMatchObject({ code: 'LAST_SUPER_ADMIN' })
  })

  it('deactivates and reactivates a user through the status field', async () => {
    await login('admin@omis.test', 'x')
    const off = await callEndpoint(ENDPOINTS.updateUser, {
      params: { id: 'u-emp' },
      input: { status: 'DEACTIVATED' },
    })
    expect(off.status).toBe('DEACTIVATED')
    const on = await callEndpoint(ENDPOINTS.updateUser, {
      params: { id: 'u-emp' },
      input: { status: 'ACTIVE' },
    })
    expect(on.status).toBe('ACTIVE')
  })

  it('limits retention to 0 to 365 days', async () => {
    await login('admin@omis.test', 'x')
    const settings = await callEndpoint(ENDPOINTS.getSettings)
    await expect(
      callEndpoint(ENDPOINTS.updateSettings, { input: { ...settings, retentionDays: 400 } }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })
    const saved = await callEndpoint(ENDPOINTS.updateSettings, {
      input: { ...settings, retentionDays: 0 },
    })
    expect(saved.retentionDays).toBe(0)
  })

  it('keeps the audit log for the Super Admin and filters it by time', async () => {
    // Log in "later" so the new login_succeeded event falls outside the range.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-05T00:00:00Z'))
    await login('admin@omis.test', 'x')
    vi.useRealTimers()
    const recent = await callEndpoint(ENDPOINTS.listAuditEvents, {
      input: { from: '2026-11-28T00:00:00Z', to: '2026-11-29T23:59:59Z' },
    })
    expect(recent.items.map((e) => e.action)).toEqual([
      'settings_changed',
      'login_succeeded',
      'recording_uploaded',
    ])
    await logout()
    await login('ceo@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.listAuditEvents)).rejects.toMatchObject({ status: 403 })
  })
})

describe('mock API: dashboards (Table 17)', () => {
  it('gives HR aggregate participation by department, never individuals (BR-08)', async () => {
    await login('hr@omis.test', 'x')
    const dashboard = await callEndpoint(ENDPOINTS.getDashboard)
    expect(dashboard.kind).toBe('HR_MANAGER')
    if (dashboard.kind !== 'HR_MANAGER') return
    expect(dashboard.participationByDepartment.length).toBeGreaterThan(0)
    expect(JSON.stringify(dashboard.participationByDepartment)).not.toMatch(/u-|Hamza|Ayesha/)
  })

  it('gives the Super Admin system status without meeting content (BR-07)', async () => {
    await login('admin@omis.test', 'x')
    const dashboard = await callEndpoint(ENDPOINTS.getDashboard)
    expect(dashboard.kind).toBe('SUPER_ADMIN')
    expect(JSON.stringify(dashboard)).not.toMatch(/PayLink|Ramzan|Zarai/)
  })
})

describe('mock API: own profile (EP-11, FR-UM-14)', () => {
  it('saves name and department', async () => {
    await login('employee@omis.test', 'x')
    const saved = await updateProfile({ name: 'Hamza R.', department: 'Design' })
    expect(saved).toMatchObject({ name: 'Hamza R.', department: 'Design', role: 'EMPLOYEE' })
    expect(await callEndpoint(ENDPOINTS.getProfile)).toMatchObject({ name: 'Hamza R.' })
  })

  it('needs the right current password for a new password', async () => {
    await login('employee@omis.test', 'x')
    await expect(updateProfile({ newPassword: 'newpass123' })).rejects.toMatchObject({
      status: 400,
      code: 'CURRENT_PASSWORD_REQUIRED',
    })
    await expect(
      updateProfile({ currentPassword: MOCK_WRONG_PASSWORD, newPassword: 'newpass123' }),
    ).rejects.toMatchObject({ status: 400, code: 'WRONG_PASSWORD' })
    await expect(
      updateProfile({ currentPassword: 'oldpass123', newPassword: 'newpass123' }),
    ).resolves.toMatchObject({ email: 'employee@omis.test' })
  })
})
