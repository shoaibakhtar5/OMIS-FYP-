import { beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../api/auth'
import { callEndpoint } from '../api/client'
import { ENDPOINTS } from '../api/endpoints'
import { updateProfile } from '../api/users'
import { DASHBOARD_WIDGETS, TASK_STATUS_LABELS, type TaskStatus } from '../types'
import { MOCK_MEETINGS, MOCK_RECORDINGS, MOCK_TASKS, MOCK_TRANSCRIPTS } from './data'
import { mockSettings, resetMockData } from './handlers'
import { MOCK_EXTRA_USERS, MOCK_ORG_ID, MOCK_USERS, MOCK_WRONG_PASSWORD } from './users'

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
  /** A meeting held outside OMIS yesterday, with its recording. */
  const upload = (extra: object = {}) => ({
    title: 'Supplier visit debrief',
    heldAt: new Date(Date.now() - 24 * 60 * 60_000).toISOString(),
    language: 'en' as const,
    participantIds: [],
    fileName: 'debrief.m4a',
    sizeBytes: 12 * 1024 * 1024,
    format: 'm4a' as const,
    consentConfirmed: true,
    ...extra,
  })

  async function sendAll(session: { recordingId: string; totalChunks: number }) {
    for (let n = 0; n < session.totalChunks; n++) {
      await callEndpoint(ENDPOINTS.uploadChunk, {
        params: { id: session.recordingId, n: String(n) },
        input: new Blob(['x']),
      })
    }
  }

  it('refuses an upload without consent (BR-05)', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.createUpload, { input: upload({ consentConfirmed: false }) }),
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' })
  })

  it('refuses a meeting that has not taken place yet', async () => {
    await login('pm@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.createUpload, { input: upload({ heldAt: inAnHour() }) }),
    ).rejects.toMatchObject({ code: 'FUTURE_DATE' })
  })

  it('lets managers upload, not employees', async () => {
    await login('employee@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.createUpload, { input: upload() })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('creates the meeting record only when the upload is complete', async () => {
    await login('pm@omis.test', 'x')
    const before = (await callEndpoint(ENDPOINTS.listMeetings, { input: { pageSize: 200 } })).total
    const session = await callEndpoint(ENDPOINTS.createUpload, {
      input: upload({ participantIds: ['u-emp'] }),
    })
    expect(session.totalChunks).toBe(3)
    await expect(
      callEndpoint(ENDPOINTS.getMeeting, { params: { id: session.meetingId } }),
    ).rejects.toMatchObject({ status: 404 })

    await sendAll(session)
    const done = await callEndpoint(ENDPOINTS.completeUpload, {
      params: { id: session.recordingId },
    })
    expect(done.status).toBe('QUEUED')
    const meeting = await callEndpoint(ENDPOINTS.getMeeting, {
      params: { id: session.meetingId },
    })
    expect(meeting).toMatchObject({ title: 'Supplier visit debrief', status: 'ENDED' })
    expect(meeting.participants.map((p) => p.id).sort()).toEqual(['u-emp', 'u-pm'])
    expect((await callEndpoint(ENDPOINTS.listMeetings, { input: { pageSize: 200 } })).total).toBe(
      before + 1,
    )
  })

  it('moves an upload through the upload path', async () => {
    await login('pm@omis.test', 'x')
    const session = await callEndpoint(ENDPOINTS.createUpload, { input: upload() })
    await sendAll(session)
    await callEndpoint(ENDPOINTS.completeUpload, { params: { id: session.recordingId } })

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
      callEndpoint(ENDPOINTS.createUpload, { input: upload({ format: 'flac' }) }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' })
    const session = await callEndpoint(ENDPOINTS.createUpload, { input: upload() })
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
    ).rejects.toMatchObject({ code: 'INVALID_STATE' })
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
    // Like the server: mapping again after that is refused (docs/ISSUES.md #26).
    await expect(
      callEndpoint(ENDPOINTS.saveSpeakerMapping, {
        params: { id: 'm-2' },
        input: { mappings: [], skip: true },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' })
  })

  it('refuses unknown or repeated labels and non-participants, like the server', async () => {
    await login('ceo@omis.test', 'x')
    const save = (mappings: { label: string; userId: string | null }[]) =>
      callEndpoint(ENDPOINTS.saveSpeakerMapping, { params: { id: 'm-2' }, input: { mappings } })
    await expect(save([{ label: 'SPEAKER_09', userId: null }])).rejects.toMatchObject({
      code: 'INVALID_MAPPING',
    })
    await expect(
      save([
        { label: 'SPEAKER_00', userId: null },
        { label: 'SPEAKER_00', userId: null },
      ]),
    ).rejects.toMatchObject({ code: 'INVALID_MAPPING' })
    await expect(save([{ label: 'SPEAKER_00', userId: 'u-admin' }])).rejects.toMatchObject({
      code: 'INVALID_PARTICIPANT',
    })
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
    await login('ceo@omis.test', 'x')
    const created = await callEndpoint(ENDPOINTS.createUser, {
      input: { name: 'Zara Iqbal', email: 'zara@omis.test', role: 'EMPLOYEE', department: 'QA' },
    })
    expect(created.user).toMatchObject({ status: 'INVITED', department: 'QA' })
    expect(created.passwordLink.link).toContain('/reset-password?token=')
    const log = await callEndpoint(ENDPOINTS.listAuditEvents, { input: {} })
    expect(log.items[0]).toMatchObject({ action: 'user_invited', objectLabel: 'Zara Iqbal' })
  })

  it('activates an invited user once a password is set from the link', async () => {
    await login('hr@omis.test', 'x')
    const link = await callEndpoint(ENDPOINTS.issuePasswordLink, { params: { id: 'u-areeba' } })
    const token = new URLSearchParams(link.link!.split('?')[1]).get('token')!
    await logout()
    await callEndpoint(ENDPOINTS.confirmPasswordReset, { input: { token, password: 'abcdefg1' } })
    expect((await login('areeba@omis.test', 'abcdefg1')).status).toBe('ACTIVE')
    await expect(
      callEndpoint(ENDPOINTS.confirmPasswordReset, { input: { token, password: 'abcdefg1' } }),
    ).rejects.toMatchObject({ code: 'LINK_INVALID' })
  })

  it('never lets you change your own role or deactivate yourself (UC-05 1.a)', async () => {
    await login('ceo@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.updateUser, {
        params: { id: 'u-ceo' },
        input: { status: 'DEACTIVATED' },
      }),
    ).rejects.toMatchObject({ code: 'OWN_ACCOUNT' })
    await expect(
      callEndpoint(ENDPOINTS.updateUser, { params: { id: 'u-ceo' }, input: { role: 'EMPLOYEE' } }),
    ).rejects.toMatchObject({ code: 'OWN_ACCOUNT' })
  })

  it('leaves CEO accounts to the CEO (HR manages everyone else)', async () => {
    await login('hr@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.createUser, {
        input: { name: 'New Boss', email: 'boss@omis.test', role: 'CEO' },
      }),
    ).rejects.toMatchObject({ code: 'CEO_ONLY' })
    await expect(
      callEndpoint(ENDPOINTS.updateUser, {
        params: { id: 'u-ceo' },
        input: { status: 'DEACTIVATED' },
      }),
    ).rejects.toMatchObject({ code: 'CEO_ONLY' })
    await expect(
      callEndpoint(ENDPOINTS.updateUser, { params: { id: 'u-emp' }, input: { role: 'CEO' } }),
    ).rejects.toMatchObject({ code: 'CEO_ONLY' })
    const moved = await callEndpoint(ENDPOINTS.updateUser, {
      params: { id: 'u-emp' },
      input: { role: 'PROJECT_MANAGER' },
    })
    expect(moved.role).toBe('PROJECT_MANAGER')
  })

  it('never creates a Super Admin inside an organization', async () => {
    await login('ceo@omis.test', 'x')
    await expect(
      callEndpoint(ENDPOINTS.createUser, {
        input: { name: 'Root', email: 'root@omis.test', role: 'SUPER_ADMIN' },
      }),
    ).rejects.toMatchObject({ status: 400 })
  })

  it("lists only the organization's own users", async () => {
    await login('ceo@omis.test', 'x')
    const users = await callEndpoint(ENDPOINTS.listUsers, { input: { pageSize: 100 } })
    expect(users.items.every((u) => u.orgId === MOCK_ORG_ID)).toBe(true)
    expect(users.items.map((u) => u.role)).not.toContain('SUPER_ADMIN')
  })

  it('deactivates and reactivates a user through the status field', async () => {
    await login('ceo@omis.test', 'x')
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
    await login('ceo@omis.test', 'x')
    const settings = await callEndpoint(ENDPOINTS.getSettings)
    await expect(
      callEndpoint(ENDPOINTS.updateSettings, { input: { ...settings, retentionDays: 400 } }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })
    const saved = await callEndpoint(ENDPOINTS.updateSettings, {
      input: { ...settings, retentionDays: 0 },
    })
    expect(saved.retentionDays).toBe(0)
  })

  it('keeps the organization audit log for the CEO and filters it by time', async () => {
    // Log in "later" so the new login_succeeded event falls outside the range.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-05T00:00:00Z'))
    await login('ceo@omis.test', 'x')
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
    await login('hr@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.listAuditEvents)).rejects.toMatchObject({ status: 403 })
  })
})

describe('mock API: dashboards (Table 17, FR-DB-05 to FR-DB-07)', () => {
  /** Every person in the demo organization: name and id. */
  const people = [...Object.values(MOCK_USERS), ...MOCK_EXTRA_USERS].filter(
    (u) => u.orgId === MOCK_ORG_ID,
  )

  it('gives each role exactly its own widgets', async () => {
    const expected: [string, string[]][] = [
      ['ceo@omis.test', [...DASHBOARD_WIDGETS.CEO]],
      ['pm@omis.test', [...DASHBOARD_WIDGETS.PROJECT_MANAGER]],
      ['employee@omis.test', [...DASHBOARD_WIDGETS.EMPLOYEE]],
      ['hr@omis.test', [...DASHBOARD_WIDGETS.HR_MANAGER]],
      ['marketing@omis.test', [...DASHBOARD_WIDGETS.MARKETING_MANAGER]],
    ]
    for (const [email, widgets] of expected) {
      await login(email, 'x')
      const { kind, ...rest } = await callEndpoint(ENDPOINTS.getDashboard)
      expect(kind, email).toBeTruthy()
      expect(Object.keys(rest).sort(), email).toEqual([...widgets].sort())
      await logout()
    }
  })

  it('sends one widget when asked, and refuses a widget of another role', async () => {
    await login('pm@omis.test', 'x')
    const part = await callEndpoint(ENDPOINTS.getDashboard, { input: { widget: 'overdueTasks' } })
    expect(Object.keys(part).sort()).toEqual(['kind', 'overdueTasks'])
    expect(part.overdueTasks?.every((t) => t.overdue)).toBe(true)
    await expect(
      callEndpoint(ENDPOINTS.getDashboard, { input: { widget: 'openRisks' } }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_WIDGET' })
  })

  it('gives an employee only their own open tasks, by due date', async () => {
    await login('employee@omis.test', 'x')
    const { openTasks = [] } = await callEndpoint(ENDPOINTS.getDashboard, {
      input: { widget: 'openTasks' },
    })
    const dated = openTasks.filter((t) => t.dueDate).map((t) => t.dueDate!)
    expect(dated).toEqual([...dated].sort())
    const own = MOCK_TASKS.filter((t) => t.ownerId === 'u-emp').map((t) => t.id)
    expect(openTasks.every((t) => own.includes(t.id))).toBe(true)
  })

  it('filters the CEO decisions by meeting date', async () => {
    await login('ceo@omis.test', 'x')
    const all = await callEndpoint(ENDPOINTS.getDashboard, {
      input: { widget: 'decisions', days: 90 },
    })
    expect(all.decisions?.length).toBeGreaterThan(0)
    const none = await callEndpoint(ENDPOINTS.getDashboard, {
      input: { widget: 'decisions', from: '2030-01-01T00:00:00Z' },
    })
    expect(none.decisions).toEqual([])
  })

  it('gives HR aggregate participation and no individual names or ids (BR-08)', async () => {
    await login('hr@omis.test', 'x')
    const dashboard = await callEndpoint(ENDPOINTS.getDashboard, { input: { days: 90 } })
    expect(dashboard.kind).toBe('HR_MANAGER')
    expect(dashboard.participationByDepartment?.length).toBeGreaterThan(0)
    const payload = JSON.stringify(dashboard)
    for (const person of people) {
      expect(payload, person.name).not.toContain(person.name)
      expect(payload, person.id).not.toContain(`"${person.id}"`)
    }
  })

  it('has no dashboard for the platform Super Admin', async () => {
    await login('admin@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.getDashboard)).rejects.toMatchObject({ status: 403 })
  })
})

describe('mock API: platform (Super Admin, EP-01 and EP-43 to EP-48)', () => {
  const request = {
    organizationName: 'Kohsar Builders',
    contactName: 'Rida Aslam',
    contactEmail: 'rida@example.com',
  }

  it('takes an access request without creating any account', async () => {
    const result = await callEndpoint(ENDPOINTS.requestOrganizationAccess, { input: request })
    expect(result.status).toBe('PENDING')
    await expect(login('rida@example.com', 'x')).rejects.toBeTruthy()
    await expect(
      callEndpoint(ENDPOINTS.requestOrganizationAccess, { input: request }),
    ).rejects.toMatchObject({ code: 'REQUEST_PENDING' })
    await expect(
      callEndpoint(ENDPOINTS.requestOrganizationAccess, {
        input: { ...request, contactEmail: 'ceo@omis.test' },
      }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' })
  })

  it('approves a request: the contact becomes the CEO of a new, empty organization', async () => {
    await callEndpoint(ENDPOINTS.requestOrganizationAccess, { input: request })
    await login('admin@omis.test', 'x')
    const pending = await callEndpoint(ENDPOINTS.listOrganizations, {
      input: { status: 'PENDING', q: 'Kohsar' },
    })
    expect(pending.items).toHaveLength(1)
    const approved = await callEndpoint(ENDPOINTS.approveOrganization, {
      params: { id: pending.items[0].id },
    })
    expect(approved.organization.status).toBe('ACTIVE')
    expect(approved.firstAccount).toMatchObject({ role: 'CEO', status: 'INVITED' })
    await expect(
      callEndpoint(ENDPOINTS.approveOrganization, { params: { id: pending.items[0].id } }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' })

    // The new CEO sets a password and sees only their own organization.
    const token = new URLSearchParams(approved.passwordLink.link!.split('?')[1]).get('token')!
    await logout()
    await callEndpoint(ENDPOINTS.confirmPasswordReset, { input: { token, password: 'abcdefg1' } })
    const ceo = await login('rida@example.com', 'abcdefg1')
    expect(ceo.orgId).toBe(approved.organization.id)
    const users = await callEndpoint(ENDPOINTS.listUsers, { input: {} })
    expect(users.items.map((u) => u.email)).toEqual(['rida@example.com'])
    const meetings = await callEndpoint(ENDPOINTS.listMeetings, { input: {} })
    expect(meetings.total).toBe(0)
  })

  it('rejects a request with a reason', async () => {
    await login('admin@omis.test', 'x')
    const rejected = await callEndpoint(ENDPOINTS.rejectOrganization, {
      params: { id: 'org-req-2' },
      input: { reason: 'Not a company e-mail address.' },
    })
    expect(rejected).toMatchObject({
      status: 'REJECTED',
      rejectionReason: 'Not a company e-mail address.',
    })
  })

  it('suspends and reactivates an organization; its users cannot sign in meanwhile', async () => {
    await login('admin@omis.test', 'x')
    await callEndpoint(ENDPOINTS.suspendOrganization, { params: { id: MOCK_ORG_ID } })
    await logout()
    await expect(login('ceo@omis.test', 'x')).rejects.toMatchObject({
      code: 'ORGANIZATION_SUSPENDED',
    })
    await expect(login('saffron@omis.test', 'x')).rejects.toMatchObject({
      code: 'ORGANIZATION_SUSPENDED',
    })

    await login('admin@omis.test', 'x')
    await callEndpoint(ENDPOINTS.reactivateOrganization, { params: { id: MOCK_ORG_ID } })
    await logout()
    expect((await login('ceo@omis.test', 'x')).role).toBe('CEO')
  })

  it('issues a new password link for the first account', async () => {
    await login('admin@omis.test', 'x')
    const link = await callEndpoint(ENDPOINTS.issueFirstAccountLink, {
      params: { id: MOCK_ORG_ID },
    })
    expect(link.link).toContain('token=')
  })

  it('keeps a platform audit log that names the organization', async () => {
    await login('admin@omis.test', 'x')
    await callEndpoint(ENDPOINTS.rejectOrganization, { params: { id: 'org-req-2' } })
    const log = await callEndpoint(ENDPOINTS.listPlatformAuditEvents, {
      input: { organizationId: 'org-req-2' },
    })
    expect(log.items[0]).toMatchObject({
      action: 'organization_rejected',
      organizationName: 'Indus Logistics',
    })
    expect(log.items.every((e) => e.organizationId === 'org-req-2')).toBe(true)
  })

  it('keeps the platform screens for the Super Admin and meetings away from them', async () => {
    await login('ceo@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.listOrganizations)).rejects.toMatchObject({ status: 403 })
    await logout()
    await login('admin@omis.test', 'x')
    await expect(callEndpoint(ENDPOINTS.listMeetings)).rejects.toMatchObject({ status: 403 })
    await expect(callEndpoint(ENDPOINTS.listUsers)).rejects.toMatchObject({ status: 403 })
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
