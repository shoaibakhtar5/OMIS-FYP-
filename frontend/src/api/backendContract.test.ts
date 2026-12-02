import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { login, logout } from './auth'
import { createApiClient } from './client'
import { ApiRequestError, isInvalidLink, malformedIdAsNotFound } from './errors'
import { getMeeting, listMeetings } from './meetings'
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
