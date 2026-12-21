import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleMockRequest, mockSettings, resetMockData } from '../mocks/handlers'
import type { Meeting, Paginated, RoomState } from '../types'
import { createApiClient } from './client'
import { groupOf, isMocked, type MockFlags } from './config'
import { ENDPOINTS } from './endpoints'
import { clearTokens, setTokens } from './tokens'

/** An access token shaped like the real server's JWT (the mock does not check the signature). */
function realToken(claims: Record<string, string>) {
  const base64url = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
  return `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(claims)}.signature`
}

const ALL_MOCK: MockFlags = {
  auth: true,
  meetings: true,
  recordings: true,
  tasks: true,
  dashboard: true,
}
const ALL_REAL: MockFlags = {
  auth: false,
  meetings: false,
  recordings: false,
  tasks: false,
  dashboard: false,
}

const PM_TOKEN = realToken({ sub: 'real-pm', org: 'real-org', role: 'PROJECT_MANAGER' })

beforeEach(() => {
  mockSettings.delayMs = 0
  resetMockData()
})

afterEach(() => {
  clearTokens()
})

describe('which endpoints use the real server', () => {
  it('puts every endpoint in one group', () => {
    expect(groupOf('EP-02')).toBe('auth')
    expect(groupOf('EP-13')).toBe('auth')
    expect(groupOf('EP-45')).toBe('auth')
    expect(groupOf('EP-14')).toBe('meetings')
    expect(groupOf('EP-39')).toBe('meetings')
    expect(groupOf('EP-17')).toBe('recordings')
    expect(groupOf('EP-26')).toBe('recordings')
    expect(groupOf('EP-27')).toBe('tasks')
    expect(groupOf('EP-34')).toBe('tasks')
    expect(groupOf('EP-35')).toBe('dashboard')
    expect(groupOf('EP-37')).toBe('dashboard')
  })

  it('sends only the groups switched off to the server', () => {
    const flags = { ...ALL_MOCK, auth: false, tasks: false }
    expect(isMocked('GET', '/users/me', flags)).toBe(false)
    expect(isMocked('GET', '/tasks/mine', flags)).toBe(false)
    expect(isMocked('GET', '/meetings', flags)).toBe(true)
    expect(isMocked('GET', '/recordings/r-1/status', flags)).toBe(true)
  })

  it('keeps every group on the mock while auth is mocked', () => {
    const flags = { ...ALL_REAL, auth: true }
    expect(isMocked('GET', '/meetings', flags)).toBe(true)
    expect(isMocked('GET', '/tasks/mine', flags)).toBe(true)
  })

  it('mocks everything while every flag is on', () => {
    expect(isMocked('POST', '/auth/login', ALL_MOCK)).toBe(true)
    expect(isMocked('GET', '/meetings', ALL_MOCK)).toBe(true)
  })

  it('sends B-01 (EP-01 to EP-13) to the server when mock mode is off', () => {
    const real: [string, string][] = [
      ['POST', '/auth/login'],
      ['POST', '/auth/refresh'],
      ['GET', '/users'],
      ['GET', '/users/me'],
      ['GET', '/users/directory'],
      ['POST', '/users/u-1/password-link'],
      ['PUT', '/organization/settings'],
      ['GET', '/audit-events?page=1'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the meeting endpoints of B-02 (EP-14 to EP-16) to the server', () => {
    const real: [string, string][] = [
      ['GET', '/meetings?status=SCHEDULED&page=2'],
      ['POST', '/meetings'],
      ['GET', '/meetings/0b6c6f1e-1111-4a4a-9a9a-123456789abc'],
      ['PATCH', '/meetings/m-1'],
      ['POST', '/meetings/m-1/cancel'],
      ['DELETE', '/meetings/m-1'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the upload and recording endpoints of B-02 (EP-17 to EP-23) to the server', () => {
    const real: [string, string][] = [
      ['POST', '/uploads'],
      ['PUT', '/recordings/r-1/chunks/0'],
      ['POST', '/recordings/r-1/complete'],
      ['GET', '/recordings/r-1/status'],
      ['POST', '/recordings/r-1/retry'],
      ['DELETE', '/recordings/r-1/file'],
      ['GET', '/recordings/r-1/playback-url'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the access request and the Super Admin platform endpoints (EP-43 to EP-48)', () => {
    const real: [string, string][] = [
      ['POST', '/organization-requests'],
      ['GET', '/platform/organizations?status=PENDING&page=1'],
      ['POST', '/platform/organizations/o-1/approve'],
      ['POST', '/platform/organizations/o-1/reject'],
      ['POST', '/platform/organizations/o-1/suspend'],
      ['POST', '/platform/organizations/o-1/reactivate'],
      ['POST', '/platform/organizations/o-1/first-account/password-link'],
      ['GET', '/platform/audit-events?page=1'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the transcript and speaker mapping of B-03 (EP-24, EP-25) to the server', () => {
    const real: [string, string][] = [
      ['GET', '/meetings/m-1/transcript?page=1&pageSize=200'],
      ['GET', '/meetings/m-1/speakers'],
      ['PUT', '/meetings/m-1/speaker-mapping'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the meeting analysis of B-04 (EP-26) to the server', () => {
    const real: [string, string][] = [
      ['GET', '/meetings/m-1/analysis'],
      ['POST', '/meetings/m-1/analysis/rerun'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the task review and tracking of B-04 (EP-27 to EP-34) to the server', () => {
    const real: [string, string][] = [
      ['GET', '/meetings/m-1/tasks'],
      ['POST', '/meetings/m-1/tasks'],
      ['GET', '/tasks/review-queue'],
      ['PATCH', '/tasks/t-1'],
      ['POST', '/tasks/t-1/approve'],
      ['POST', '/tasks/approve-batch'],
      ['POST', '/tasks/t-1/reject'],
      ['POST', '/tasks/t-1/reassign'],
      ['GET', '/tasks/mine?status=APPROVED&page=1'],
      ['POST', '/tasks/t-1/status'],
      ['GET', '/tasks/t-1/history'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends the live room (EP-38 to EP-41) to the server', () => {
    const real: [string, string][] = [
      ['POST', '/meetings/m-1/start'],
      ['POST', '/meetings/m-1/join-token'],
      ['POST', '/meetings/m-1/end'],
      ['GET', '/meetings/m-1/room'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('sends every contract endpoint to the server once all groups are real', () => {
    for (const [name, e] of Object.entries(ENDPOINTS)) {
      const path = e.path.replace(/\{[^}]+\}/g, 'x-1')
      expect(isMocked(e.method, path, ALL_REAL), name).toBe(false)
    }
    // A path that is no endpoint of the contract stays on the mock.
    expect(isMocked('GET', '/not-an-endpoint', ALL_REAL)).toBe(true)
  })

  it('sends the dashboard, search and notifications (EP-35 to EP-37) to the server', () => {
    const real: [string, string][] = [
      ['GET', '/dashboard?widget=decisions'],
      ['GET', '/search?q=budget'],
      ['GET', '/notifications'],
      ['POST', '/notifications/n-1/read'],
      ['POST', '/notifications/read-all'],
    ]
    for (const [method, path] of real) expect(isMocked(method, path, ALL_REAL), path).toBe(false)
  })

  it('lets the client pick mock or server per request', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'real-pm' }), { status: 200 }))
    const { request } = createApiClient({
      // Meetings switched back to the mock; everything else on the server.
      useMocks: (method, path) => isMocked(method, path, { ...ALL_REAL, meetings: true }),
      baseUrl: 'http://api.test',
      fetchFn,
    })
    setTokens({ accessToken: PM_TOKEN, refreshToken: 'r', expiresIn: 1800 })

    expect(await request('/users/me')).toEqual({ id: 'real-pm' })
    const room = await request<RoomState>('/meetings/m-4/room')

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0][0]).toBe('http://api.test/users/me')
    expect(room.meetingId).toBe('m-4')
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
