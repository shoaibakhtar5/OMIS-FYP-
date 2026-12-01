import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { navForRole } from '../layouts/navigation'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { MOCK_USERS } from '../mocks/users'
import { renderApp } from '../test/renderApp'
import { ROLES, type Role } from '../types'
import { APP_ROUTES } from './routeTable'

/*
  Role guards for all six roles, checked against the SRS permission matrix
  (Table 15) written out here by hand, so a wrong entry in routeTable.ts is
  caught instead of copied. The server enforces the same rules (RBAC); these
  tests make sure the screens never offer what a role may not do.
*/

const ALL: Role[] = [...ROLES]
const MEETING_ROLES: Role[] = [
  'CEO',
  'PROJECT_MANAGER',
  'EMPLOYEE',
  'HR_MANAGER',
  'MARKETING_MANAGER',
]
const MANAGERS: Role[] = ['CEO', 'PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER']
const SUPER_ADMIN: Role[] = ['SUPER_ADMIN']

const EXPECTED_ACCESS: Record<string, Role[]> = {
  '/dashboard': ALL,
  '/meetings': MEETING_ROLES,
  '/meetings/new': MANAGERS,
  '/meetings/:meetingId/edit': MANAGERS,
  '/meetings/:meetingId/upload': MANAGERS,
  '/meetings/:meetingId': MEETING_ROLES,
  '/meetings/:meetingId/speakers': MANAGERS,
  '/meetings/:meetingId/join': MEETING_ROLES,
  '/meetings/:meetingId/live': MEETING_ROLES,
  '/tasks/review': MANAGERS,
  '/tasks/mine': MEETING_ROLES,
  '/search': MEETING_ROLES,
  '/notifications': ALL,
  '/admin/users': SUPER_ADMIN,
  '/admin/settings': SUPER_ADMIN,
  '/admin/audit-log': SUPER_ADMIN,
  '/profile': ALL,
}

/** Screens that show meeting content; never open to the Super Admin (BR-07). */
const MEETING_CONTENT = [
  '/meetings/:meetingId',
  '/meetings/:meetingId/speakers',
  '/meetings/:meetingId/live',
  '/tasks/review',
  '/tasks/mine',
  '/search',
]

/** A real address for a route pattern. */
const urlOf = (path: string) => path.replace(':meetingId', 'm-1')

const CASES = APP_ROUTES.flatMap((route) =>
  ROLES.map((role) => ({
    path: route.path,
    role,
    allowed: EXPECTED_ACCESS[route.path]?.includes(role),
  })),
)

beforeEach(() => {
  mockSettings.delayMs = 0
  resetMockData()
})

describe('route table matches the SRS permission matrix', () => {
  it('lists every screen exactly once', () => {
    const paths = APP_ROUTES.map((route) => route.path)
    expect(new Set(paths).size).toBe(paths.length)
    expect([...paths].sort()).toEqual(Object.keys(EXPECTED_ACCESS).sort())
  })

  it.each(APP_ROUTES.map((route) => [route.path, route.roles] as const))(
    '%s has the expected roles',
    (path, roles) => {
      expect([...roles].sort()).toEqual([...EXPECTED_ACCESS[path]].sort())
    },
  )

  it('keeps every meeting-content screen away from the Super Admin (BR-07)', () => {
    for (const path of MEETING_CONTENT) {
      expect(EXPECTED_ACCESS[path], path).not.toContain('SUPER_ADMIN')
    }
  })

  it('lets HR read meeting records like the other managers (SRS Table 15)', () => {
    expect(EXPECTED_ACCESS['/meetings/:meetingId']).toContain('HR_MANAGER')
    expect(EXPECTED_ACCESS['/tasks/review']).toContain('HR_MANAGER')
  })
})

describe('route guard for every screen and every role', () => {
  it.each(CASES)('$path as $role: allowed=$allowed', ({ path, role, allowed }) => {
    renderApp(urlOf(path), MOCK_USERS[role])
    const blocked = screen.queryByRole('heading', { level: 1, name: 'No access' })
    if (allowed) expect(blocked).toBeNull()
    else expect(blocked).toBeInTheDocument()
  })

  it.each(APP_ROUTES.map((route) => route.path))(
    '%s sends a signed-out visitor to login',
    (path) => {
      renderApp(urlOf(path), null)
      expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    },
  )
})

describe('sidebar per role (SDS Table 51)', () => {
  const EXPECTED_MENU: Record<Role, string[]> = {
    SUPER_ADMIN: [
      'Dashboard',
      'Users',
      'Organization settings',
      'Audit log',
      'Notifications',
      'Profile',
    ],
    CEO: ['Dashboard', 'Meetings', 'Review queue', 'Search', 'Notifications', 'Profile'],
    PROJECT_MANAGER: [
      'Dashboard',
      'Meetings',
      'Schedule meeting',
      'Review queue',
      'My tasks',
      'Search',
      'Notifications',
      'Profile',
    ],
    EMPLOYEE: ['Dashboard', 'Meetings', 'My tasks', 'Search', 'Notifications', 'Profile'],
    HR_MANAGER: [
      'Dashboard',
      'Meetings',
      'Schedule meeting',
      'Review queue',
      'My tasks',
      'Search',
      'Notifications',
      'Profile',
    ],
    MARKETING_MANAGER: [
      'Dashboard',
      'Meetings',
      'Schedule meeting',
      'Review queue',
      'My tasks',
      'Search',
      'Notifications',
      'Profile',
    ],
  }

  it.each([...ROLES])('%s sees its menu items in order', (role) => {
    const labels = navForRole(role).flatMap((section) => section.items.map((item) => item.label))
    expect(labels).toEqual(EXPECTED_MENU[role])
  })

  it.each([...ROLES])('%s only gets links it may open', (role) => {
    for (const item of navForRole(role).flatMap((section) => section.items)) {
      expect(EXPECTED_ACCESS[item.path], item.path).toContain(role)
    }
  })
})
