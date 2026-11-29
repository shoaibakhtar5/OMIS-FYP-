import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { login, logout } from './auth'
import { createApiClient } from './client'
import { ApiRequestError } from './errors'
import { getMeeting, listMeetings } from './meetings'
import { approveTask, listTasks, rejectTask, updateTaskStatus } from './tasks'
import { clearTokens, getAccessToken, setTokens } from './tokens'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('mock API: auth', () => {
  it('signs in a mock user and stores the access token', async () => {
    const user = await login('ceo@omis.test', 'any-password')
    expect(user.role).toBe('CEO')
    expect(getAccessToken()).toBe('mock-access-u-ceo')
  })

  it('rejects an unknown email', async () => {
    await expect(login('nobody@omis.test', 'x')).rejects.toMatchObject({ status: 401 })
  })

  it('rejects requests without a token', async () => {
    await expect(listMeetings()).rejects.toMatchObject({ status: 401 })
  })
})

describe('mock API: meetings', () => {
  it('only returns meetings from the user organization', async () => {
    await login('employee@omis.test', 'x')
    const page = await listMeetings()
    expect(page.total).toBeGreaterThan(0)
    expect(page.items.every((m) => m.orgId === 'org-demo')).toBe(true)
    await expect(getMeeting('m-x')).rejects.toMatchObject({ status: 404 })
  })

  it('blocks meeting content for the Super Admin (BR-07)', async () => {
    await login('admin@omis.test', 'x')
    await expect(listMeetings()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
  })

  it('shows HR only the meetings they took part in', async () => {
    await login('hr@omis.test', 'x')
    const page = await listMeetings()
    expect(page.items.every((m) => m.participantIds.includes('u-hr'))).toBe(true)
  })
})

describe('mock API: tasks', () => {
  it('filters tasks by status', async () => {
    await login('pm@omis.test', 'x')
    const page = await listTasks({ status: 'SUGGESTED' })
    expect(page.items.map((t) => t.id)).toEqual(['t-1', 't-4'])
  })

  it('returns only my tasks with mine=true', async () => {
    await login('employee@omis.test', 'x')
    const page = await listTasks({ mine: true })
    expect(page.items.length).toBeGreaterThan(0)
    expect(page.items.every((t) => t.ownerId === 'u-emp')).toBe(true)
  })

  it('lets a reviewer approve a suggested task', async () => {
    await login('ceo@omis.test', 'x')
    const task = await approveTask('t-1')
    expect(task).toMatchObject({ status: 'APPROVED', reviewedBy: 'u-ceo' })
  })

  it('lets a reviewer reject a suggested task', async () => {
    await login('pm@omis.test', 'x')
    const task = await rejectTask('t-4', 'Already done')
    expect(task.status).toBe('REJECTED')
  })

  it('does not let an employee approve a suggested task', async () => {
    await login('employee@omis.test', 'x')
    await expect(approveTask('t-1')).rejects.toMatchObject({ status: 403 })
  })

  it('lets the owner move their own task forward', async () => {
    await login('employee@omis.test', 'x')
    const task = await updateTaskStatus('t-3', 'COMPLETED')
    expect(task.status).toBe('COMPLETED')
  })

  it('does not approve through the status endpoint', async () => {
    await login('ceo@omis.test', 'x')
    await expect(updateTaskStatus('t-1', 'APPROVED')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_TRANSITION',
    })
  })

  it('rejects a transition that is not allowed', async () => {
    await login('ceo@omis.test', 'x')
    await expect(updateTaskStatus('t-2', 'SUGGESTED')).rejects.toMatchObject({ status: 400 })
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
