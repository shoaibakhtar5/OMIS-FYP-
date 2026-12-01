import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from './client'
import { ApiRequestError, isInvalidLink } from './errors'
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
})
