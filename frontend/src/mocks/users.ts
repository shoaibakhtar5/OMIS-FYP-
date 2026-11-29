import type { Role, User } from '../types'

/** Demo organization used by all mock data. */
export const MOCK_ORG_ID = 'org-demo'

/** One mock user per role, so every screen can be tried with every role. */
export const MOCK_USERS: Record<Role, User> = {
  SUPER_ADMIN: {
    id: 'u-admin',
    name: 'Sana Malik',
    email: 'admin@omis.test',
    role: 'SUPER_ADMIN',
    orgId: MOCK_ORG_ID,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  },
  CEO: {
    id: 'u-ceo',
    name: 'Ayesha Khan',
    email: 'ceo@omis.test',
    role: 'CEO',
    orgId: MOCK_ORG_ID,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  },
  PROJECT_MANAGER: {
    id: 'u-pm',
    name: 'Bilal Ahmed',
    email: 'pm@omis.test',
    role: 'PROJECT_MANAGER',
    orgId: MOCK_ORG_ID,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  },
  EMPLOYEE: {
    id: 'u-emp',
    name: 'Hamza Raza',
    email: 'employee@omis.test',
    role: 'EMPLOYEE',
    orgId: MOCK_ORG_ID,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  },
  HR_MANAGER: {
    id: 'u-hr',
    name: 'Fatima Noor',
    email: 'hr@omis.test',
    role: 'HR_MANAGER',
    orgId: MOCK_ORG_ID,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  },
  MARKETING_MANAGER: {
    id: 'u-mkt',
    name: 'Usman Tariq',
    email: 'marketing@omis.test',
    role: 'MARKETING_MANAGER',
    orgId: MOCK_ORG_ID,
    active: true,
    createdAt: '2026-09-01T09:00:00+05:00',
  },
}
