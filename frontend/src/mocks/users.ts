import type { Organization, Role, User } from '../types'

/** Demo organization used by all mock data: a software house in Islamabad. */
export const MOCK_ORG_ID = 'org-demo'

export const MOCK_ORGANIZATION: Organization = {
  id: MOCK_ORG_ID,
  name: 'Nexora Technologies',
}

/** Mock logins accept any password except this one, which always fails (lockout tests). */
export const MOCK_WRONG_PASSWORD = 'wrong-password'

function user(
  id: string,
  name: string,
  email: string,
  role: Role,
  department: string | null,
  extra: Partial<User> = {},
): User {
  return {
    id,
    orgId: MOCK_ORG_ID,
    name,
    email,
    role,
    department,
    status: 'ACTIVE',
    createdAt: '2026-09-01T04:00:00Z',
    lastLoginAt: null,
    ...extra,
  }
}

/** One mock user per role, so every screen can be tried with every role. */
export const MOCK_USERS: Record<Role, User> = {
  // The platform owner: runs OMIS and belongs to no customer organization.
  SUPER_ADMIN: user('u-admin', 'Sana Malik', 'admin@omis.test', 'SUPER_ADMIN', null, {
    orgId: null,
  }),
  CEO: user('u-ceo', 'Ayesha Khan', 'ceo@omis.test', 'CEO', 'Management'),
  PROJECT_MANAGER: user('u-pm', 'Bilal Ahmed', 'pm@omis.test', 'PROJECT_MANAGER', 'Engineering'),
  EMPLOYEE: user('u-emp', 'Hamza Raza', 'employee@omis.test', 'EMPLOYEE', 'Engineering'),
  HR_MANAGER: user('u-hr', 'Fatima Noor', 'hr@omis.test', 'HR_MANAGER', 'People'),
  MARKETING_MANAGER: user(
    'u-mkt',
    'Usman Tariq',
    'marketing@omis.test',
    'MARKETING_MANAGER',
    'Marketing',
  ),
}

/** More users so the user table shows the Invited and Deactivated states. */
export const MOCK_EXTRA_USERS: User[] = [
  user('u-areeba', 'Areeba Shah', 'areeba@omis.test', 'EMPLOYEE', 'Engineering', {
    status: 'INVITED',
    createdAt: '2026-11-27T05:00:00Z',
  }),
  user('u-omar', 'Omar Farooq', 'omar@omis.test', 'EMPLOYEE', 'Engineering', {
    status: 'DEACTIVATED',
  }),
  // CEO of a suspended organization: cannot sign in (ORGANIZATION_SUSPENDED).
  user('u-saffron', 'Zainab Iqbal', 'saffron@omis.test', 'CEO', 'Management', {
    orgId: 'org-saffron',
  }),
]
