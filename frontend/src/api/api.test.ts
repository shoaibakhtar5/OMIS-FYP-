import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { MOCK_WRONG_PASSWORD } from '../mocks/users'
import { login, logout } from './auth'
import { callEndpoint, createApiClient } from './client'
import { ENDPOINTS } from './endpoints'
import { ApiRequestError } from './errors'
import { getMeeting, getTranscript, listMeetings } from './meetings'
import { userDirectory } from './users'
import {
  allMyTasks,
  approveTask,
  myTasks,
  rejectTask,
  reviewQueue,
  updateTaskStatus,
} from './tasks'
import { clearTokens, getAccessToken, setTokens } from './tokens'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('mock API: auth (UC-02)', () => {
  it('signs in a mock user and stores the access token', async () => {
    const user = await login('ceo@omis.test', 'any-password')
    expect(user.role).toBe('CEO')
    expect(getAccessToken()).toBe('mock-access-u-ceo')
  })

  it('gives the same message for an unknown e-mail and a wrong password (FR-UM-03)', async () => {
    const unknown = await login('nobody@omis.test', 'x').catch((e: unknown) => e)
    const wrong = await login('ceo@omis.test', MOCK_WRONG_PASSWORD).catch((e: unknown) => e)
    expect(unknown).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' })
    expect(wrong).toMatchObject({ status: 401, message: (unknown as Error).message })
  })

  it('locks the account after five failed attempts (FR-UM-04)', async () => {
    for (let i = 0; i < 4; i++) {
      await expect(login('pm@omis.test', MOCK_WRONG_PASSWORD)).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      })
    }
    const fifth = await login('pm@omis.test', MOCK_WRONG_PASSWORD).catch((e: unknown) => e)
    expect(fifth).toMatchObject({ code: 'ACCOUNT_LOCKED' })
    expect((fifth as ApiRequestError).details?.lockedUntil).toBeTruthy()
    // Locked: even the right password is refused without being checked.
    await expect(login('pm@omis.test', 'correct-password')).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
    })
  })

  it('tells a deactivated user to contact the administrator (UC-02 2.d)', async () => {
    await expect(login('omar@omis.test', 'password1')).rejects.toMatchObject({
      code: 'ACCOUNT_INACTIVE',
    })
  })

  it('rejects requests without a token', async () => {
    await expect(listMeetings()).rejects.toMatchObject({ status: 401 })
  })
})

describe('mock API: meetings (Table 15)', () => {
  it('leaves the Super Admin out of the participant and owner pickers (BR-07)', async () => {
    await login('pm@omis.test', 'x')
    const entries = await userDirectory()
    expect(entries.length).toBeGreaterThan(0)
    expect(entries.some((e) => e.role === 'SUPER_ADMIN')).toBe(false)
  })

  it('reads a transcript page by page until every passage is in (EP-24, UI-11)', async () => {
    await login('pm@omis.test', 'x')
    const whole = await getTranscript('m-1')
    const paged = await getTranscript('m-1', 3)
    expect(whole.items.length).toBeGreaterThan(3)
    expect(paged.items.map((s) => s.id)).toEqual(whole.items.map((s) => s.id))
    expect(paged.total).toBe(whole.items.length)
  })

  it('only returns meetings of the organization the user takes part in', async () => {
    await login('employee@omis.test', 'x')
    const page = await listMeetings()
    expect(page.total).toBeGreaterThan(0)
    expect(page.items.every((m) => m.orgId === 'org-demo')).toBe(true)
    expect(page.items.every((m) => m.participants.some((p) => p.id === 'u-emp'))).toBe(true)
    await expect(getMeeting('m-x')).rejects.toMatchObject({ status: 404 })
  })

  it('lets the CEO see every meeting of the organization', async () => {
    await login('ceo@omis.test', 'x')
    const page = await listMeetings({ pageSize: 100 })
    expect(page.items.map((m) => m.id)).toContain('m-9')
  })

  it('refuses a meeting the user does not take part in, without details', async () => {
    await login('employee@omis.test', 'x')
    await expect(getMeeting('m-6')).rejects.toMatchObject({ status: 403, code: 'NO_ACCESS' })
  })

  it('blocks meeting content for the Super Admin (BR-07)', async () => {
    await login('admin@omis.test', 'x')
    await expect(listMeetings()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
  })

  it('shows HR only the meetings they took part in', async () => {
    await login('hr@omis.test', 'x')
    const page = await listMeetings()
    expect(page.items.length).toBeGreaterThan(0)
    expect(page.items.every((m) => m.participants.some((p) => p.id === 'u-hr'))).toBe(true)
  })

  it('splits the meeting status from the processing status (DD-12)', async () => {
    await login('ceo@omis.test', 'x')
    const meeting = await getMeeting('m-2')
    expect(meeting.status).toBe('ENDED')
    expect(meeting.recording).toMatchObject({
      source: 'UPLOAD',
      status: 'AWAITING_SPEAKER_MAPPING',
    })
  })
})

describe('mock API: tasks (Table 16)', () => {
  it('lists the review queue of the meetings the user may review', async () => {
    await login('pm@omis.test', 'x')
    expect((await reviewQueue()).map((t) => t.id)).toEqual(['t-1'])
    await logout()
    await login('ceo@omis.test', 'x')
    expect((await reviewQueue()).map((t) => t.id).sort()).toEqual(['t-1', 't-4'])
  })

  it('reads all tasks of the caller, page by page (EP-33)', async () => {
    await login('employee@omis.test', 'x')
    const { items, total } = await myTasks()
    expect(total).toBeGreaterThan(1)
    expect((await allMyTasks(1)).map((t) => t.id)).toEqual(items.map((t) => t.id))
    // The server refuses more than 100 per page, so the default must stay within it.
    await expect(myTasks({ pageSize: 101 })).rejects.toMatchObject({ status: 422 })
    expect(await allMyTasks()).toHaveLength(total)
  })

  it('keeps suggested and rejected tasks out of My tasks (BR-02)', async () => {
    await login('employee@omis.test', 'x')
    const page = await myTasks()
    expect(page.items.map((t) => t.id).sort()).toEqual(['t-3', 't-7'])
  })

  it('lets the organizer approve a suggested task', async () => {
    await login('pm@omis.test', 'x')
    const task = await approveTask('t-1')
    expect(task.status).toBe('APPROVED')
  })

  it('requires an owner before approving (BR-11)', async () => {
    await login('ceo@omis.test', 'x')
    await expect(approveTask('t-4')).rejects.toMatchObject({ code: 'OWNER_REQUIRED' })
    const task = await approveTask('t-4', { ownerId: 'u-mkt' })
    expect(task).toMatchObject({ status: 'APPROVED', ownerName: 'Usman Tariq' })
  })

  it('does not let someone who is not organizer or CEO review (BR-03)', async () => {
    await login('pm@omis.test', 'x')
    await expect(approveTask('t-4', { ownerId: 'u-mkt' })).rejects.toMatchObject({
      code: 'NOT_REVIEWER',
    })
  })

  it('lets a reviewer reject a suggested task', async () => {
    await login('marketing@omis.test', 'x')
    const task = await rejectTask('t-4', 'Already done')
    expect(task).toMatchObject({ status: 'REJECTED', rejectReason: 'Already done' })
  })

  it('lets only the assignee change the status (UC-19 2.b)', async () => {
    await login('employee@omis.test', 'x')
    expect((await updateTaskStatus('t-3', 'COMPLETED')).status).toBe('COMPLETED')
    await logout()
    await login('ceo@omis.test', 'x')
    await expect(updateTaskStatus('t-7', 'IN_PROGRESS')).rejects.toMatchObject({
      code: 'NOT_ASSIGNEE',
    })
  })

  it('rejects a transition that is not allowed', async () => {
    await login('pm@omis.test', 'x')
    await expect(updateTaskStatus('t-2', 'SUGGESTED')).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    })
  })

  it('records every change in the task history (FR-TM-10)', async () => {
    await login('pm@omis.test', 'x')
    await approveTask('t-1')
    const history = await callEndpoint(ENDPOINTS.taskHistory, { params: { id: 't-1' } })
    expect(history.at(-1)).toMatchObject({ action: 'APPROVED', userName: 'Bilal Ahmed' })
  })
})

describe('real API client', () => {
  afterEach(() => {
    clearTokens()
  })

  it('calls the backend with JSON and the bearer token', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify([{ id: 'm-1' }]), { status: 200 }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'abc', refreshToken: 'def', expiresIn: 1800 })

    const result = await request('/meetings')

    expect(result).toEqual([{ id: 'm-1' }])
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('http://api.test/meetings')
    expect(init.headers.Authorization).toBe('Bearer abc')
  })

  it('sends an upload chunk as raw bytes', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    const chunk = new Blob(['audio'])

    await request('/recordings/r-1/chunks/0', { method: 'PUT', body: chunk })

    const [, init] = fetchFn.mock.calls[0]
    expect(init.body).toBe(chunk)
    expect(init.headers['Content-Type']).toBe('application/octet-stream')
  })

  it('throws ApiRequestError with the server message and clears tokens on 401', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'TOKEN_EXPIRED', message: 'Token expired' }), {
        status: 401,
      }),
    )
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'old', refreshToken: 'def', expiresIn: 1800 })

    const error = await request('/meetings').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiRequestError)
    expect(error).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED', message: 'Token expired' })
    expect(getAccessToken()).toBeNull()
  })
})
