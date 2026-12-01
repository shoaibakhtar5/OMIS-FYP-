import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleMockRequest, mockSettings, resetMockData } from '../mocks/handlers'
import type { Meeting, Paginated } from '../types'
import { createApiClient } from './client'
import { isMocked } from './config'
import { clearTokens, setTokens } from './tokens'

/** An access token shaped like the real server's JWT (the mock does not check the signature). */
function realToken(claims: Record<string, string>) {
  const base64url = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
  return `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(claims)}.signature`
}

const PM_TOKEN = realToken({ sub: 'real-pm', org: 'real-org', role: 'PROJECT_MANAGER' })

beforeEach(() => {
  mockSettings.delayMs = 0
  resetMockData()
})

afterEach(() => {
  clearTokens()
})

describe('which endpoint groups use the real server', () => {
  it('mocks everything while mock mode is on', () => {
    expect(isMocked('/auth/login', true)).toBe(true)
    expect(isMocked('/meetings', true)).toBe(true)
  })

  it('sends the B-01 groups to the server when mock mode is off', () => {
    for (const path of [
      '/auth/login',
      '/auth/refresh',
      '/users',
      '/users/me',
      '/users/directory',
      '/users/u-1/password-link',
      '/organization/settings',
      '/audit-events?page=1',
    ]) {
      expect(isMocked(path, false), path).toBe(false)
    }
  })

  it('keeps the groups the backend has not built on the mock', () => {
    for (const path of ['/meetings', '/meetings/m-1/transcript', '/tasks/mine', '/dashboard']) {
      expect(isMocked(path, false), path).toBe(true)
    }
  })

  it('lets the client pick mock or server per request', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'real-pm' }), { status: 200 }))
    const { request } = createApiClient({
      useMocks: (path) => isMocked(path, false),
      baseUrl: 'http://api.test',
      fetchFn,
    })
    setTokens({ accessToken: PM_TOKEN, refreshToken: 'r', expiresIn: 1800 })

    expect(await request('/users/me')).toEqual({ id: 'real-pm' })
    const meetings = await request<Paginated<Meeting>>('/meetings')

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0][0]).toBe('http://api.test/users/me')
    expect(meetings.items.length).toBeGreaterThan(0)
  })
})

describe('mock answering for a user the real server signed in', () => {
  it('lets the real user stand in for the demo user with the same role', async () => {
    const page = (await handleMockRequest(
      'GET',
      '/meetings',
      undefined,
      PM_TOKEN,
    )) as Paginated<Meeting>

    const organized = page.items.filter((m) => m.organizer.id === 'real-pm')
    expect(organized.length).toBeGreaterThan(0)
    expect(page.items.every((m) => m.orgId === 'real-org')).toBe(true)
    expect(page.items.some((m) => m.organizer.id === 'u-pm')).toBe(false)
  })

  it('keeps role rules: a real Super Admin still cannot read meetings', async () => {
    const admin = realToken({ sub: 'real-admin', org: 'real-org', role: 'SUPER_ADMIN' })
    await expect(handleMockRequest('GET', '/meetings', undefined, admin)).rejects.toMatchObject({
      status: 403,
    })
  })

  it('refuses a token it cannot read', async () => {
    await expect(
      handleMockRequest('GET', '/meetings', undefined, 'not-a-token'),
    ).rejects.toMatchObject({ status: 401 })
    const badRole = realToken({ sub: 'x', org: 'y', role: 'JANITOR' })
    await expect(handleMockRequest('GET', '/meetings', undefined, badRole)).rejects.toMatchObject({
      status: 401,
    })
  })
})
