import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MOCK_USERS } from '../mocks/users'
import { renderApp } from '../test/renderApp'
import { ROLES, type Role, type User } from '../types'

function renderAt(path: string, user: User | null) {
  renderApp(path, user)
}

/** Who may open each guarded page. Every other role must get "No access". */
const ACCESS: [string, string | RegExp, Role[]][] = [
  // The platform's Super Admin works outside organizations (docs/ISSUES.md).
  ['/platform/organizations', 'Organizations', ['SUPER_ADMIN']],
  ['/platform/audit-log', 'Audit log', ['SUPER_ADMIN']],
  // Inside an organization, the CEO and HR manage users; only the CEO
  // changes the settings and reads the organization's audit log.
  ['/admin/users', 'Users', ['CEO', 'HR_MANAGER']],
  ['/admin/settings', 'Organization settings', ['CEO']],
  ['/admin/audit-log', 'Audit log', ['CEO']],
  [
    '/uploads/new',
    'Upload a recording',
    ['CEO', 'PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER'],
  ],
  // The dashboard greets the CEO and the employee by name.
  [
    '/dashboard',
    /^(Dashboard|Good \w+, \w+|Your week, \w+)$/,
    ['CEO', 'PROJECT_MANAGER', 'EMPLOYEE', 'HR_MANAGER', 'MARKETING_MANAGER'],
  ],
  ['/tasks/review', 'Review queue', ['CEO', 'PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER']],
  [
    '/meetings/new',
    'Schedule a meeting',
    ['CEO', 'PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER'],
  ],
  [
    '/meetings',
    'Meetings',
    ['CEO', 'PROJECT_MANAGER', 'EMPLOYEE', 'HR_MANAGER', 'MARKETING_MANAGER'],
  ],
  [
    '/tasks/mine',
    'My tasks',
    ['CEO', 'PROJECT_MANAGER', 'EMPLOYEE', 'HR_MANAGER', 'MARKETING_MANAGER'],
  ],
  ['/profile', 'Profile', [...ROLES]],
]

const CASES = ACCESS.flatMap(([path, title, allowed]) =>
  ROLES.map((role) => ({ path, title, role, allowed: allowed.includes(role) })),
)

describe('route guard per role', () => {
  it.each(CASES)('$path as $role: allowed=$allowed', ({ path, title, role, allowed }) => {
    renderAt(path, MOCK_USERS[role])
    // The Super Admin has no dashboard: /dashboard sends them home to Organizations.
    const expected = allowed ? title : path === '/dashboard' ? 'Organizations' : 'No access'
    expect(screen.getByRole('heading', { level: 1, name: expected })).toBeInTheDocument()
  })
})

describe('AppRoutes', () => {
  it('sends a signed-out visitor to the login page', () => {
    renderAt('/meetings', null)
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('shows the landing page to a signed-out visitor at /', async () => {
    renderAt('/', null)
    expect(
      // The page is loaded on demand, which can take a moment the first time.
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Turn meetings into meaningful insights' },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument()
  })

  it('sends a signed-in user from / to their role home page', () => {
    renderAt('/', MOCK_USERS.HR_MANAGER)
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  })

  it('shows a page the role is allowed to see', () => {
    renderAt('/tasks/review', MOCK_USERS.PROJECT_MANAGER)
    expect(screen.getByRole('heading', { name: 'Review queue' })).toBeInTheDocument()
  })

  it('blocks a page the role is not allowed to see', () => {
    renderAt('/tasks/review', MOCK_USERS.EMPLOYEE)
    expect(screen.getByRole('heading', { name: 'No access' })).toBeInTheDocument()
  })

  it('keeps meeting content away from the Super Admin', () => {
    renderAt('/meetings/m-1', MOCK_USERS.SUPER_ADMIN)
    expect(screen.getByRole('heading', { name: 'No access' })).toBeInTheDocument()
  })

  it('shows a 404 page for unknown paths', () => {
    renderAt('/does-not-exist', MOCK_USERS.CEO)
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})
