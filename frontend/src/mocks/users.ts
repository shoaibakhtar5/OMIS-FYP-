import type { Organization, Role, User } from '../types'

/** Demo organization used by all mock data: a software house in Islamabad. */
export const MOCK_ORG_ID = 'org-demo'

export const MOCK_ORGANIZATION: Organization = {
  id: MOCK_ORG_ID,
  name: 'Nexora Technologies',
}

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
    active: true,
    invitationPending: false,
    createdAt: '2026-09-01T09:00:00+05:00',
    ...extra,
  }
}

/** One mock user per role, so every screen can be tried with every role. */
export const MOCK_USERS: Record<Role, User> = {
  SUPER_ADMIN: user('u-admin', 'Sana Malik', 'admin@omis.test', 'SUPER_ADMIN', 'IT'),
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
    invitationPending: true,
    createdAt: '2026-11-27T10:00:00+05:00',
  }),
  user('u-omar', 'Omar Farooq', 'omar@omis.test', 'EMPLOYEE', 'Engineering', {
    active: false,
  }),
]
