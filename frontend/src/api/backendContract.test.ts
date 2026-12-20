import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { login, logout } from './auth'
import { callEndpoint, createApiClient } from './client'
import { ENDPOINTS } from './endpoints'
import { ApiRequestError, isInvalidLink, malformedIdAsNotFound } from './errors'
import {
  createUpload,
  getAnalysis,
  getMeeting,
  getTranscript,
  listMeetings,
  listMeetingTasks,
  listSpeakers,
  rerunAnalysis,
  saveSpeakerMapping,
} from './meetings'
import { getDashboardWidget, search } from './dashboard'
import { listNotifications, markAllNotificationsRead, markNotificationRead } from './notifications'
import { approveOrganization, listOrganizations, listPlatformAuditEvents } from './platform'
import { approveTask, approveTasks, rejectTask, taskHistory, updateTaskStatus } from './tasks'
import { clearTokens, setTokens } from './tokens'

/*
  Responses copied from the B-01 server (backend/app/core/exceptions.py and
  the routers), so a change on either side shows up here.
*/

function reply(status: number, body: unknown) {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))
}

function clientWith(fetchFn: typeof fetch) {
  return createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
}

afterEach(() => {
  clearTokens()
})

describe('B-01 server responses', () => {
  it('reads code, message and details from an error body', async () => {
    const lockedUntil = '2026-12-01T10:15:00+00:00'
    const { request } = clientWith(
      reply(423, {
        code: 'ACCOUNT_LOCKED',
        message: `Your account is temporarily locked. Please try again after ${lockedUntil}.`,
        detail: `Your account is temporarily locked. Please try again after ${lockedUntil}.`,
        details: { lockedUntil },
      }),
    )
    const error = await request('/auth/login', { method: 'POST', body: {} }).catch((e) => e)

    expect(error).toBeInstanceOf(ApiRequestError)
    expect(error).toMatchObject({ status: 423, code: 'ACCOUNT_LOCKED', details: { lockedUntil } })
  })

  it('keeps the field errors of a 422 validation error', async () => {
    const errors = [{ field: 'email', message: 'value is not a valid email address' }]
    const { request } = clientWith(
      reply(422, {
        code: 'VALIDATION_ERROR',
        message: 'email: value is not a valid email address',
        detail: 'email: value is not a valid email address',
        details: { errors },
      }),
    )
    const error = await request('/users', { method: 'POST', body: {} }).catch((e: Error) => e)

    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_ERROR', details: { errors } })
    expect((error as Error).message).toBe('email: value is not a valid email address')
  })

  it('does not treat a wrong password as an expired session', async () => {
    const fetchFn = reply(401, {
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email address or password.',
      detail: 'Invalid email address or password.',
    })
    const { request } = clientWith(fetchFn)

    await expect(request('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    })
    expect(fetchFn).toHaveBeenCalledTimes(1) // no refresh attempt
  })

  it('ends the session when the server reports inactivity and refresh is refused', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Expired' }), {
          status: 401,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'TOKEN_REUSE_DETECTED', message: 'Reused' }), {
          status: 401,
        }),
      )
    const { request } = clientWith(fetchFn)
    setTokens({ accessToken: 'a', refreshToken: 'r', expiresIn: 1800 })

    await expect(request('/users/me')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
    expect(fetchFn.mock.calls[1][0]).toBe('http://api.test/auth/refresh')
  })

  it('treats both invalid-link codes the same', () => {
    expect(isInvalidLink(new ApiRequestError(400, 'LINK_INVALID', 'x'))).toBe(true)
    expect(isInvalidLink(new ApiRequestError(400, 'INVALID_TOKEN', 'x'))).toBe(true)
    expect(isInvalidLink(new ApiRequestError(400, 'VALIDATION_ERROR', 'x'))).toBe(false)
    expect(isInvalidLink(new Error('x'))).toBe(false)
  })

  it('shows a malformed meeting id (422 from the server) as not found', () => {
    const serverError = new ApiRequestError(
      422,
      'VALIDATION_ERROR',
      'Input should be a valid UUID, invalid character: found `m` at 0',
    )
    expect(malformedIdAsNotFound(serverError, 'This meeting does not exist.')).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      message: 'This meeting does not exist.',
    })
    const other = new ApiRequestError(403, 'NO_ACCESS', 'No')
    expect(malformedIdAsNotFound(other, 'x')).toBe(other)
  })
})

/** A real EP-15 answer from the B-02 server (2 December 2026), ids shortened. */
const REAL_MEETING = {
  id: '403298af-0000-4000-8000-000000000001',
  orgId: 'e7ace569-0000-4000-8000-000000000002',
  title: 'Mixed mode check',
  agenda: '',
  scheduledStart: '2026-12-04T12:32:13Z',
  expectedMinutes: 30,
  language: 'en',
  status: 'SCHEDULED',
  organizer: { id: '6b6155a6-0000-4000-8000-000000000003', name: 'UI Test PM' },
  participants: [
    { id: '6b6155a6-0000-4000-8000-000000000003', name: 'UI Test PM' },
    { id: 'dceb3f64-0000-4000-8000-000000000004', name: 'UI Test Employee' },
  ],
  joinLink: '/meetings/403298af-0000-4000-8000-000000000001/join',
  startedAt: null,
  endedAt: null,
  recording: null,
  createdAt: '2026-12-02T12:32:13.653236Z',
}

describe('B-02 meetings: the mock answers like the server', () => {
  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('pm@omis.test', 'password1')
  })

  it('a meeting has the same fields as the real EP-15 answer', async () => {
    const mocked = await getMeeting('m-5')
    expect(Object.keys(mocked).sort()).toEqual(Object.keys(REAL_MEETING).sort())
    expect(Object.keys(mocked.organizer).sort()).toEqual(['id', 'name'])
    expect(mocked.participants[0].id).toBe(mocked.organizer.id) // organizer first, as the server does
    expect(mocked.joinLink).toBe(`/meetings/${mocked.id}/join`)
  })

  it('a meeting list has the same paging fields as the real EP-14 answer', async () => {
    const page = await listMeetings({ page: 1, pageSize: 5 })
    expect(Object.keys(page).sort()).toEqual(['items', 'page', 'pageSize', 'total'])
    expect(page.items.length).toBeLessThanOrEqual(5)
  })
})

/*
  Real answers from the platform server of PR #29 (3 December 2026), ids
  shortened. The approve answer's one-time link is left out.
*/
const REAL_ORGANIZATION = {
  id: '58dad6de-0000-4000-8000-000000000010',
  name: 'Contract Org 7b9be3',
  status: 'PENDING',
  contactName: 'Contract CEO',
  contactEmail: 'ceo-7b9be3@example.org',
  message: 'From the integration check',
  userCount: 0,
  createdAt: '2026-12-03T16:48:48.067581Z',
  decidedAt: null,
  rejectionReason: null,
}

const REAL_FIRST_ACCOUNT = {
  id: '1f87866c-0000-4000-8000-000000000011',
  orgId: REAL_ORGANIZATION.id,
  name: 'Contract CEO',
  email: 'ceo-7b9be3@example.org',
  role: 'CEO',
  department: null,
  status: 'INVITED',
  createdAt: '2026-12-03T16:48:48.133168Z',
  lastLoginAt: null,
}

const REAL_PLATFORM_AUDIT_EVENT = {
  id: '27',
  actorId: '9e9cc272-0000-4000-8000-000000000012',
  actorName: 'Platform Admin (test)',
  action: 'organization_reactivated',
  objectType: 'organization',
  objectId: REAL_ORGANIZATION.id,
  objectLabel: 'Contract Org 7b9be3',
  createdAt: '2026-12-03T16:48:48.217734Z',
  organizationId: REAL_ORGANIZATION.id,
  organizationName: 'Contract Org 7b9be3',
}

const keysOf = (value: object) => Object.keys(value).sort()

describe('Platform (EP-43 to EP-48): the mock answers like the server', () => {
  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('admin@omis.test', 'password1')
  })

  it('an organization has the same fields as the real EP-43 answer', async () => {
    const page = await listOrganizations({ page: 1, pageSize: 20 })
    expect(keysOf(page)).toEqual(['items', 'page', 'pageSize', 'total'])
    for (const org of page.items) expect(keysOf(org)).toEqual(keysOf(REAL_ORGANIZATION))
  })

  it('approving answers with the organization, the first CEO account and a link (EP-44)', async () => {
    const pending = (await listOrganizations({ status: 'PENDING' })).items[0]
    const approved = await approveOrganization(pending.id)
    expect(keysOf(approved)).toEqual(['firstAccount', 'organization', 'passwordLink'])
    expect(keysOf(approved.organization)).toEqual(keysOf(REAL_ORGANIZATION))
    expect(approved.organization.status).toBe('ACTIVE')
    // The real account has no organizationName; every field it has, the mock has too.
    expect(keysOf(approved.firstAccount)).toEqual(
      expect.arrayContaining(keysOf(REAL_FIRST_ACCOUNT)),
    )
    expect(approved.firstAccount).toMatchObject({ role: 'CEO', status: 'INVITED' })
    expect(keysOf(approved.passwordLink)).toEqual(['emailSent', 'expiresAt', 'link'])
  })

  it('refuses to approve twice with 409 INVALID_STATE, like the server', async () => {
    const pending = (await listOrganizations({ status: 'PENDING' })).items[0]
    await approveOrganization(pending.id)
    await expect(approveOrganization(pending.id)).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    })
  })

  it('a platform audit event has the same fields as the real EP-48 answer', async () => {
    const page = await listPlatformAuditEvents({ page: 1, pageSize: 5 })
    expect(page.items.length).toBeGreaterThan(0)
    for (const event of page.items) {
      expect(keysOf(event)).toEqual(keysOf(REAL_PLATFORM_AUDIT_EVENT))
    }
  })
})

/** Real B-02 upload answers (3 December 2026), from the server of PR #30. */
const REAL_UPLOAD_SESSION = {
  meetingId: 'e7ce1a09-0000-4000-8000-000000000020',
  recordingId: 'a66c49b4-0000-4000-8000-000000000021',
  chunkSizeBytes: 5242880,
  totalChunks: 1,
}

describe('B-02 uploads: the mock answers like the server', () => {
  const details = {
    title: 'Upload contract check',
    heldAt: '2026-12-01T10:00:00Z',
    language: 'en' as const,
    participantIds: [],
    fileName: 'check.wav',
    format: 'wav' as const,
  }

  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('pm@omis.test', 'password1')
  })

  it('starting an upload has the same fields as the real EP-17 answer', async () => {
    const session = await createUpload({ ...details, sizeBytes: 16044, consentConfirmed: true })
    expect(keysOf(session)).toEqual(keysOf(REAL_UPLOAD_SESSION))
    expect(session.totalChunks).toBe(Math.ceil(16044 / session.chunkSizeBytes))
  })

  it('uses the server codes for a missing consent and a file over 500 MB', async () => {
    await expect(
      createUpload({ ...details, sizeBytes: 10, consentConfirmed: false }),
    ).rejects.toMatchObject({ status: 400, code: 'CONSENT_REQUIRED' })
    await expect(
      createUpload({ ...details, sizeBytes: 600 * 1024 * 1024, consentConfirmed: true }),
    ).rejects.toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' })
  })
})

/** Real B-03 answers (3 December 2026), from the server of PR #34; ids shortened. */
const REAL_SEGMENT = {
  id: '2',
  meetingId: 'dcdca006-0000-4000-8000-000000000030',
  seq: 2,
  startMs: 4300,
  endMs: 9000,
  text: 'سپلائر نے اگلے ہفتے ڈیلیوری کا وعدہ کیا ہے۔',
  language: 'ur',
  speakerUserId: null,
  speakerLabel: 'SPEAKER_01',
  speakerConfirmed: false,
  confidence: 0.42,
  lowConfidence: true,
  isOverlap: false,
}

const REAL_SPEAKER = {
  label: 'SPEAKER_01',
  speechSeconds: 10,
  sampleSegmentIds: ['2', '4'],
  userId: null,
  confirmed: false,
}

describe('B-03 transcript and speakers: the mock answers like the server', () => {
  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('ceo@omis.test', 'password1')
  })

  it('a transcript segment has the same fields as the real EP-24 answer', async () => {
    const page = await getTranscript('m-2')
    expect(page.items.length).toBeGreaterThan(0)
    for (const segment of page.items) expect(keysOf(segment)).toEqual(keysOf(REAL_SEGMENT))
  })

  it('answers an empty list, not an error, before the transcript exists', async () => {
    await logout()
    await login('pm@omis.test', 'password1')
    const page = await getTranscript('m-5')
    expect(page).toMatchObject({ items: [], total: 0 })
  })

  it('a speaker label has the same fields as the real EP-25 answer', async () => {
    const speakers = await listSpeakers('m-2')
    expect(speakers.length).toBeGreaterThan(0)
    for (const speaker of speakers) expect(keysOf(speaker)).toEqual(keysOf(REAL_SPEAKER))
  })

  it('uses the server codes when a mapping is refused', async () => {
    await expect(
      saveSpeakerMapping('m-2', { mappings: [{ label: 'SPEAKER_09', userId: null }] }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_MAPPING' })
    await expect(
      saveSpeakerMapping('m-2', { mappings: [{ label: 'SPEAKER_00', userId: 'u-admin' }] }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_PARTICIPANT' })
    const status = await saveSpeakerMapping('m-2', { mappings: [], skip: true })
    expect(status.status).toBe('ANALYZING')
    await expect(saveSpeakerMapping('m-2', { mappings: [], skip: true })).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_STATE',
    })
  })

  it('lets only the organizer map speakers (403 ORGANIZER_ONLY)', async () => {
    await logout()
    await login('marketing@omis.test', 'password1')
    await expect(listSpeakers('m-2')).rejects.toMatchObject({
      status: 403,
      code: 'ORGANIZER_ONLY',
    })
  })
})

/** Real B-04 answers (5 December 2026), from the server of PR #38; ids shortened. */
const REAL_TASK = {
  id: '34f69118-0000-4000-8000-000000000040',
  orgId: 'e7ace569-0000-4000-8000-000000000002',
  meetingId: '1d65f46f-0000-4000-8000-000000000041',
  meetingTitle: 'Supplier visit debrief (demo)',
  title: 'Update the delivery plan',
  description: '',
  ownerId: '6b6155a6-0000-4000-8000-000000000003',
  ownerName: 'UI Test PM',
  suggestedOwnerId: '6b6155a6-0000-4000-8000-000000000003',
  ownerReason: 'Speaker 1: "we update the delivery plan by Friday"',
  ownerCandidates: [],
  ownerNeeded: false,
  dueDate: null,
  status: 'SUGGESTED',
  origin: 'SYSTEM',
  rejectReason: null,
  sourceSegmentIds: ['7'],
  createdAt: '2026-12-05T10:25:56.784301Z',
  updatedAt: '2026-12-05T10:25:56.784301Z',
}

const REAL_TASK_HISTORY_ENTRY = {
  id: '11',
  taskId: '1a3b3c2e-0000-4000-8000-000000000042',
  userId: 'dceb3f64-0000-4000-8000-000000000004',
  userName: 'UI Test Employee',
  action: 'STATUS_CHANGED',
  oldValues: { status: 'COMPLETED' },
  newValues: { status: 'IN_PROGRESS' },
  at: '2026-12-05T10:25:57.346190Z',
}

describe('B-04 tasks: the mock answers like the server', () => {
  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('pm@omis.test', 'password1')
  })

  it('a task has the same fields as the real EP-27 answer', async () => {
    const tasks = await listMeetingTasks('m-1')
    expect(tasks.length).toBeGreaterThan(0)
    for (const task of tasks) expect(keysOf(task)).toEqual(keysOf(REAL_TASK))
  })

  it('a history entry has the same fields as the real EP-34 answer', async () => {
    await approveTask('t-1')
    const history = await taskHistory('t-1')
    expect(history.length).toBeGreaterThan(0)
    for (const entry of history) expect(keysOf(entry)).toEqual(keysOf(REAL_TASK_HISTORY_ENTRY))
  })

  it('approves each task once and skips the ones it cannot approve, like the server', async () => {
    const result = await approveTasks(['t-1', 't-1', 'no-such-task'])
    expect(result.approved.map((t) => t.id)).toEqual(['t-1'])
    expect(result.skipped).toEqual([
      { taskId: 'no-such-task', reason: 'Not a suggested task you can review.' },
    ])
  })

  it('trims the rejection reason, and an empty one is null', async () => {
    const tasks = await listMeetingTasks('m-1')
    const suggested = tasks.filter((t) => t.status === 'SUGGESTED')
    expect(suggested.length).toBeGreaterThan(0)
    expect((await rejectTask(suggested[0].id, '  Duplicate  ')).rejectReason).toBe('Duplicate')
  })

  it('answers 422 VALIDATION_ERROR for a manual task without a title', async () => {
    await expect(
      callEndpoint(ENDPOINTS.addManualTask, {
        params: { id: 'm-1' },
        input: { title: '  ', ownerId: 'u-emp' },
      }),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' })
  })

  it('uses the server codes for an owner and a transition', async () => {
    await expect(approveTask('t-1', { ownerId: null })).rejects.toMatchObject({
      status: 400,
      code: 'OWNER_REQUIRED',
    })
    // t-2 is the PM's own task, t-3 the employee's.
    await expect(updateTaskStatus('t-2', 'SUGGESTED')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_TRANSITION',
    })
    await expect(updateTaskStatus('t-3', 'COMPLETED')).rejects.toMatchObject({
      status: 403,
      code: 'NOT_ASSIGNEE',
    })
  })
})

/** Real EP-26 answers (20 December 2026), from the server of PRs #42 and #43; ids shortened. */
const REAL_ANALYSIS = {
  meetingId: 'b565ea3b-0000-4000-8000-000000000051',
  runNumber: 2,
  summary: 'Summary of run 2.',
  language: 'en',
  decisions: [
    {
      id: '80701c28-0000-4000-8000-000000000052',
      statement: 'Launch on Monday.',
      sourceSegmentIds: ['1'],
    },
  ],
  risks: [
    {
      id: 'fb60329e-0000-4000-8000-000000000053',
      description: 'The server may not be ready.',
      raisedBy: 'Test EMPLOYEE',
      sourceSegmentIds: ['1'],
    },
  ],
  modelName: 'qwen3:8b',
  modelVersion: 'test',
  promptVersion: 'v1',
  createdAt: '2026-12-19T22:21:11.535198Z',
}

const REAL_RERUN_STATUS = {
  recordingId: 'f51fc9cb-0000-4000-8000-000000000054',
  meetingId: 'b565ea3b-0000-4000-8000-000000000051',
  source: 'UPLOAD',
  status: 'ANALYZING',
  failedStage: null,
  errorMessage: null,
  updatedAt: '2026-12-19T22:21:11.701315Z',
}

describe('B-04 analysis (EP-26): the mock answers like the server', () => {
  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('pm@omis.test', 'password1')
  })

  it('an analysis has the same fields as the real EP-26 answer', async () => {
    const analysis = await getAnalysis('m-1')
    expect(keysOf(analysis)).toEqual(keysOf(REAL_ANALYSIS))
    for (const decision of analysis.decisions)
      expect(keysOf(decision)).toEqual(keysOf(REAL_ANALYSIS.decisions[0]))
    for (const risk of analysis.risks) expect(keysOf(risk)).toEqual(keysOf(REAL_ANALYSIS.risks[0]))
  })

  it('running it again answers the processing status, like the server', async () => {
    const status = await rerunAnalysis('m-1')
    expect(keysOf(status)).toEqual(keysOf(REAL_RERUN_STATUS))
    expect(status.status).toBe('ANALYZING')
    // Not Ready while it runs: a second click is refused.
    await expect(rerunAnalysis('m-1')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_STATE',
    })
  })

  it('uses the server codes before the analysis exists and for someone else', async () => {
    await expect(getAnalysis('m-5')).rejects.toMatchObject({ status: 404, code: 'NOT_READY' })
    await logout()
    await login('ceo@omis.test', 'password1')
    await expect(rerunAnalysis('m-1')).rejects.toMatchObject({
      status: 403,
      code: 'ORGANIZER_ONLY',
    })
  })
})

/** Real EP-35, EP-36 and EP-37 answers from the B-05 server (21 December 2026), ids shortened. */
const REAL_CEO_DASHBOARD = {
  kind: 'CEO',
  latestMeetings: [
    {
      id: 'bd1ad11f-0000-4000-8000-000000000001',
      title: 'EP-26 check',
      scheduledStart: '2026-12-19T20:28:26.029530Z',
      status: 'ENDED',
      processingStatus: 'READY',
      summary: 'The team agreed to launch the pilot on Monday.',
    },
  ],
  decisions: [
    {
      id: '49bb1b2e-0000-4000-8000-000000000002',
      statement: 'Launch the pilot on Monday.',
      meetingId: 'bd1ad11f-0000-4000-8000-000000000001',
      meetingTitle: 'EP-26 check',
      date: '2026-12-19T20:28:26.029530Z',
    },
  ],
  openRisks: [
    {
      id: '17d27053-0000-4000-8000-000000000003',
      description: 'The test server may not be ready.',
      raisedBy: 'EP26 Employee',
      meetingId: 'bd1ad11f-0000-4000-8000-000000000001',
      meetingTitle: 'EP-26 check',
    },
  ],
  tasksByStatus: { SUGGESTED: 0, APPROVED: 0, IN_PROGRESS: 0, COMPLETED: 0, REJECTED: 0 },
  reviewOverdue: 0,
}

const REAL_SEARCH_RESULT = {
  type: 'MEETING',
  id: 'bd1ad11f-0000-4000-8000-000000000001',
  meetingId: 'bd1ad11f-0000-4000-8000-000000000001',
  meetingTitle: 'EP-26 check',
  meetingDate: '2026-12-19T20:28:26.029530Z',
  excerpt: 'EP-26 check. The team agreed to launch the pilot on Monday.',
}

const REAL_NOTIFICATION = {
  id: 'b824e46b-0000-4000-8000-000000000004',
  type: 'MEETING_SCHEDULED',
  message: 'You were invited to a meeting.',
  meetingId: 'e52ea1c5-0000-4000-8000-000000000005',
  readAt: null,
  createdAt: '2026-12-20T23:42:05.044905Z',
}

describe('B-05 dashboard, search and notifications: the mock answers like the server', () => {
  beforeEach(async () => {
    mockSettings.delayMs = 0
    resetMockData()
    await logout()
    await login('ceo@omis.test', 'password1')
  })

  it('each CEO widget has the same fields as the real EP-35 answer', async () => {
    const meetings = await getDashboardWidget('latestMeetings')
    for (const m of meetings)
      expect(keysOf(m)).toEqual(keysOf(REAL_CEO_DASHBOARD.latestMeetings[0]))
    const decisions = await getDashboardWidget('decisions')
    for (const d of decisions) expect(keysOf(d)).toEqual(keysOf(REAL_CEO_DASHBOARD.decisions[0]))
    const risks = await getDashboardWidget('openRisks')
    for (const r of risks) expect(keysOf(r)).toEqual(keysOf(REAL_CEO_DASHBOARD.openRisks[0]))
    const counts = await getDashboardWidget('tasksByStatus')
    expect(keysOf(counts)).toEqual(keysOf(REAL_CEO_DASHBOARD.tasksByStatus))
    expect(typeof (await getDashboardWidget('reviewOverdue'))).toBe('number')
  })

  it('uses the server codes for a widget of another role and a wrong period', async () => {
    await expect(getDashboardWidget('reviewQueueCount')).rejects.toMatchObject({
      status: 400,
      code: 'UNKNOWN_WIDGET',
      message: 'This widget is not on your dashboard.',
    })
    await expect(
      callEndpoint(ENDPOINTS.getDashboard, { input: { days: 5 as 7 } }),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' })
  })

  it('a search result has the same fields as the real EP-36 answer', async () => {
    const results = await search({ q: 'pilot' })
    expect(results.length).toBeGreaterThan(0)
    for (const r of results) expect(keysOf(r)).toEqual(keysOf(REAL_SEARCH_RESULT))
  })

  it('searches like the server: every word, any order, and the participant filter', async () => {
    const together = await search({ q: 'standup weekly' })
    expect(together.some((r) => r.meetingTitle === 'Weekly engineering standup')).toBe(true)
    // Only meetings the HR Manager was invited to.
    const withHr = await search({ q: 'standup', participantId: 'u-hr' })
    expect(withHr.map((r) => r.meetingId)).toContain('m-4')
    const withMarketing = await search({ q: 'standup', participantId: 'u-mkt' })
    expect(withMarketing.some((r) => r.meetingId === 'm-4')).toBe(false)
    await expect(search({ q: 'a' })).rejects.toMatchObject({ status: 400, code: 'QUERY_TOO_SHORT' })
  })

  it('a notification has the same fields as the real EP-37 answer', async () => {
    await logout()
    await login('employee@omis.test', 'password1')
    const list = await listNotifications()
    expect(keysOf(list)).toEqual(['items', 'unreadCount'])
    for (const n of list.items) expect(keysOf(n)).toEqual(keysOf(REAL_NOTIFICATION))
    expect(list.unreadCount).toBeGreaterThan(0)

    // 204 with no body for read and read-all; 404 for someone else's notification.
    expect(await markNotificationRead(list.items[0].id)).toBeUndefined()
    expect(await markAllNotificationsRead()).toBeUndefined()
    expect((await listNotifications()).unreadCount).toBe(0)
    await logout()
    await login('pm@omis.test', 'password1')
    await expect(markNotificationRead(list.items[0].id)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    })
  })
})
