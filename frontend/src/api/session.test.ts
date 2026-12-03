import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { login, logout, restoreSession } from './auth'
import { noteActivity } from './activity'
import { createApiClient } from './client'
import { clearTokens, getAccessToken, getRefreshToken, onSessionEnd, setTokens } from './tokens'

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status })
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  vi.useRealTimers()
  clearTokens()
})

describe('token storage', () => {
  it('keeps the access token in memory only', async () => {
    await login('ceo@omis.test', 'password1')
    expect(getAccessToken()).toBe('mock-access-u-ceo')
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('mock-access')
  })

  it('keeps the refresh token for this tab only, never in localStorage', async () => {
    await login('ceo@omis.test', 'password1')
    expect(sessionStorage.getItem('omis-refresh-token')).toBe('mock-refresh-u-ceo')
    expect(localStorage.length).toBe(0)
  })

  it('clears both tokens on logout', async () => {
    await login('ceo@omis.test', 'password1')
    await logout()
    expect(getAccessToken()).toBeNull()
    expect(getRefreshToken()).toBeNull()
  })
})

describe('restoring a session', () => {
  it('signs the user back in from the refresh token after a reload', async () => {
    await login('pm@omis.test', 'password1')
    setTokens({ accessToken: '', refreshToken: 'mock-refresh-u-pm', expiresIn: 0 })
    const user = await restoreSession()
    expect(user?.id).toBe('u-pm')
    expect(getAccessToken()).toBe('mock-access-u-pm')
  })

  it('returns null without a refresh token', async () => {
    expect(await restoreSession()).toBeNull()
  })
})

describe('refresh and expiry (real client)', () => {
  it('refreshes once on 401 and retries the request', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json(401, { code: 'TOKEN_EXPIRED', message: 'Expired' }))
      .mockResolvedValueOnce(json(200, { accessToken: 'new', refreshToken: 'r2', expiresIn: 1800 }))
      .mockResolvedValueOnce(json(200, [{ id: 'm-1' }]))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'old', refreshToken: 'r1', expiresIn: 1800 })

    expect(await request('/meetings')).toEqual([{ id: 'm-1' }])
    expect(fetchFn.mock.calls[1][0]).toBe('http://api.test/auth/refresh')
    expect(fetchFn.mock.calls[2][1].headers.Authorization).toBe('Bearer new')
    expect(getRefreshToken()).toBe('r2')
  })

  it('shares one refresh between parallel requests', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/refresh')) {
        return json(200, { accessToken: 'new', refreshToken: 'r2', expiresIn: 1800 })
      }
      const auth = (init?.headers as Record<string, string>).Authorization
      return auth === 'Bearer new' ? json(200, []) : json(401, { code: 'X', message: 'Expired' })
    })
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'old', refreshToken: 'r1', expiresIn: 1800 })

    await Promise.all([request('/meetings'), request('/tasks'), request('/me')])
    const refreshCalls = fetchFn.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'))
    expect(refreshCalls).toHaveLength(1)
  })

  it('ends the session as expired when the refresh fails', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const fetchFn = vi.fn().mockResolvedValue(json(401, { code: 'X', message: 'Expired' }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'old', refreshToken: 'r1', expiresIn: 1800 })

    await expect(request('/meetings')).rejects.toMatchObject({ status: 401 })
    expect(ended).toHaveBeenCalledWith('expired')
    expect(getRefreshToken()).toBeNull()
    stop()
  })

  it('logs out after one failed refresh and never retries the request again', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json(401, { code: 'TOKEN_EXPIRED', message: 'Expired' }))
      .mockResolvedValueOnce(json(401, { code: 'INVALID_TOKEN', message: 'Revoked' }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'old', refreshToken: 'r1', expiresIn: 1800 })

    await expect(request('/meetings')).rejects.toMatchObject({ status: 401 })
    // The request, one refresh, and nothing after it.
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(ended).toHaveBeenCalledTimes(1)
    expect(ended).toHaveBeenCalledWith('expired')
    expect(getAccessToken()).toBeNull()
    stop()
  })

  it('ends the session as suspended when the organization is suspended', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const suspended = { code: 'ORGANIZATION_SUSPENDED', message: 'Suspended' }
    const fetchFn = vi.fn().mockResolvedValue(json(403, suspended))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 1800 })

    await expect(request('/meetings')).rejects.toMatchObject({ status: 403 })
    expect(ended).toHaveBeenCalledWith('suspended')
    expect(getRefreshToken()).toBeNull()
    stop()
  })

  it('keeps "suspended" as the reason when the refresh is refused for it', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json(401, { code: 'TOKEN_EXPIRED', message: 'Expired' }))
      .mockResolvedValueOnce(json(403, { code: 'ORGANIZATION_SUSPENDED', message: 'Suspended' }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'old', refreshToken: 'r1', expiresIn: 1800 })

    await expect(request('/meetings')).rejects.toMatchObject({ status: 401 })
    expect(ended.mock.calls).toEqual([['suspended']])
    stop()
  })

  it('does not end the session on a 403 that only refuses one action', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const fetchFn = vi.fn().mockResolvedValue(json(403, { code: 'NO_ACCESS', message: 'No' }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    setTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 1800 })

    await expect(request('/meetings/m-9')).rejects.toMatchObject({ status: 403 })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(ended).not.toHaveBeenCalled()
    expect(getRefreshToken()).toBe('r1')
    stop()
  })

  it('does not treat a failed login as an expired session', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const fetchFn = vi
      .fn()
      .mockResolvedValue(json(401, { code: 'INVALID_CREDENTIALS', message: 'No' }))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })

    await expect(request('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(ended).not.toHaveBeenCalled()
    stop()
  })

  it('refreshes automatically a minute before the access token expires', async () => {
    vi.useFakeTimers()
    const fetchFn = vi
      .fn()
      .mockResolvedValue(json(200, { accessToken: 'new', refreshToken: 'r2', expiresIn: 1800 }))
    const client = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    client.startSession({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 1800 })

    await vi.advanceTimersByTimeAsync(1800_000 - 61_000)
    expect(fetchFn).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(getAccessToken()).toBe('new')
  })
})

describe('inactivity (NFR-SEC-14)', () => {
  const MINUTE = 60_000
  const newTokens = () => json(200, { accessToken: 'new', refreshToken: 'r2', expiresIn: 1800 })

  function startClient() {
    vi.useFakeTimers()
    const fetchFn = vi.fn().mockImplementation(async () => newTokens())
    const client = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    client.startSession({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 1800 })
    return fetchFn
  }

  it('ends the session after 30 minutes without activity', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    startClient()

    await vi.advanceTimersByTimeAsync(29 * MINUTE)
    expect(ended).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(ended).toHaveBeenCalledWith('expired')
    expect(getRefreshToken()).toBeNull()
    stop()
  })

  it('keeps an active user signed in and refreshes for them', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const fetchFn = startClient()

    for (let minute = 0; minute < 70; minute += 10) {
      await vi.advanceTimersByTimeAsync(10 * MINUTE)
      noteActivity()
    }
    expect(ended).not.toHaveBeenCalled()
    expect(fetchFn).toHaveBeenCalledTimes(2) // at about 29 and 58 minutes
    stop()
  })

  it('does not refresh for a user who did nothing since the last token', async () => {
    vi.useFakeTimers()
    const fetchFn = vi
      .fn()
      .mockImplementation(async () =>
        json(200, { accessToken: 'new', refreshToken: 'r2', expiresIn: 300 }),
      )
    const client = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    // Five-minute tokens, so refreshes come well before the idle limit.
    client.startSession({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 300 })

    await vi.advanceTimersByTimeAsync(4 * MINUTE) // signing in counted as activity
    expect(fetchFn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5 * MINUTE) // nothing done since that token
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(getRefreshToken()).toBe('r2') // still signed in: the idle limit is not reached
  })
})
