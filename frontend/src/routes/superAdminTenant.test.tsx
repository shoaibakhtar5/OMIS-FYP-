import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as handlers from '../mocks/handlers'
import { MOCK_USERS } from '../mocks/users'
import { renderApp } from '../test/renderApp'
import { allowedRoutes, ROUTE_ACCESS, type AppPath } from './access'

/*
  The platform Super Admin belongs to no organization (orgId is null,
  docs/ISSUES.md #23), so no screen may ask the server for an organization's
  data on their behalf: only the platform endpoints, their own profile and
  the auth endpoints.
*/

vi.mock('../mocks/handlers', async (importOriginal) => {
  const original = await importOriginal<typeof handlers>()
  return { ...original, handleMockRequest: vi.fn(original.handleMockRequest) }
})

const PLATFORM_ONLY = /^\/(platform\/|users\/me$|auth\/)/

/** The paths the app requested since the last reset, without query strings. */
function requestedPaths() {
  return vi.mocked(handlers.handleMockRequest).mock.calls.map(([, path]) => path.split('?')[0])
}

const urlOf = (path: string) => path.replace(':meetingId', 'm-1')

beforeEach(() => {
  handlers.mockSettings.delayMs = 0
  handlers.resetMockData()
  vi.mocked(handlers.handleMockRequest).mockClear()
})

describe('Super Admin requests no tenant data', () => {
  it('has no organization id', () => {
    expect(MOCK_USERS.SUPER_ADMIN.orgId).toBeNull()
  })

  it.each(allowedRoutes('SUPER_ADMIN'))('%s asks only for platform data', async (path) => {
    renderApp(urlOf(path), MOCK_USERS.SUPER_ADMIN)
    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
    // The profile page shows the signed-in user and sends nothing.
    if (path !== '/profile') expect(requestedPaths().length).toBeGreaterThan(0)
    for (const requested of requestedPaths()) expect(requested).toMatch(PLATFORM_ONLY)
  })

  it.each(
    (Object.keys(ROUTE_ACCESS) as AppPath[]).filter(
      (path) => !allowedRoutes('SUPER_ADMIN').includes(path),
    ),
  )('%s is refused and asks for no organization data', async (path) => {
    renderApp(urlOf(path), MOCK_USERS.SUPER_ADMIN)
    // Refused: the "No access" page, or the Super Admin's home page.
    expect(
      await screen.findByRole('heading', { name: /^(No access|Organizations)$/ }),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
    for (const requested of requestedPaths()) expect(requested).toMatch(PLATFORM_ONLY)
  })
})
