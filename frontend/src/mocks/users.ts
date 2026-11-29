import type { Organization, Role, User } from '../types'

/** Demo organization used by all mock data: a software house in Islamabad. */
export const MOCK_ORG_ID = 'org-demo'

export const MOCK_ORGANIZATION: Organization = {
  id: MOCK_ORG_ID,
  name: 'Nexora Technologies',
}

function user(id: string, name: string, email: string, role: Role): User {
  return {
    id,
    orgId: MOCK_ORG_ID,
    name,
    email,
    role,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  }
}

/** One mock user per role, so every screen can be tried with every role. */
export const MOCK_USERS: Record<Role, User> = {
  SUPER_ADMIN: user('u-admin', 'Sana Malik', 'admin@omis.test', 'SUPER_ADMIN'),
  CEO: user('u-ceo', 'Ayesha Khan', 'ceo@omis.test', 'CEO'),
  PROJECT_MANAGER: user('u-pm', 'Bilal Ahmed', 'pm@omis.test', 'PROJECT_MANAGER'),
  EMPLOYEE: user('u-emp', 'Hamza Raza', 'employee@omis.test', 'EMPLOYEE'),
  HR_MANAGER: user('u-hr', 'Fatima Noor', 'hr@omis.test', 'HR_MANAGER'),
  MARKETING_MANAGER: user('u-mkt', 'Usman Tariq', 'marketing@omis.test', 'MARKETING_MANAGER'),
}
