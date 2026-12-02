import { MANAGER_ROLES, MEETING_ROLES, ROLES, USER_MANAGER_ROLES, type Role } from '../types'
import type { IconName } from './icons'

export interface NavItem {
  label: string
  path: string
  icon: IconName
  /** Roles that see this item in the sidebar. */
  roles: Role[]
}

export interface NavSection {
  /** Optional heading; the wireframes use one plain list. */
  title?: string
  items: NavItem[]
}

const SUPER_ADMIN: Role[] = ['SUPER_ADMIN']
/** Managers who organize meetings, plus employees: everyone with "My tasks". */
const TASK_OWNERS: Role[] = ['PROJECT_MANAGER', 'EMPLOYEE', 'HR_MANAGER', 'MARKETING_MANAGER']
const ORGANIZERS: Role[] = ['PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER']

/*
  Sidebar menu, after SDS Table 51 with the platform model (docs/ISSUES.md):
  - Super Admin (runs the OMIS platform, no organization): Organizations,
    Audit log (platform), Profile
  - CEO: Dashboard, Meetings, Upload recording, Review queue, Search, Users,
    Organization settings, Notifications, Profile
  - PM, Marketing: Dashboard, Meetings, Schedule meeting, Upload recording,
    Review queue, My tasks, Search, Notifications, Profile
  - HR: as PM, plus Users
  - Employee: Dashboard, Meetings, My tasks, Search, Notifications, Profile
  The server enforces access (RBAC); this list only hides links a role
  cannot use. The CEO schedules from the Meetings page.
*/
export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      {
        label: 'Organizations',
        path: '/platform/organizations',
        icon: 'building',
        roles: SUPER_ADMIN,
      },
      { label: 'Audit log', path: '/platform/audit-log', icon: 'audit', roles: SUPER_ADMIN },
      { label: 'Dashboard', path: '/dashboard', icon: 'dashboard', roles: MEETING_ROLES },
      { label: 'Meetings', path: '/meetings', icon: 'meetings', roles: MEETING_ROLES },
      { label: 'Schedule meeting', path: '/meetings/new', icon: 'plus', roles: ORGANIZERS },
      { label: 'Upload recording', path: '/uploads/new', icon: 'upload', roles: MANAGER_ROLES },
      { label: 'Review queue', path: '/tasks/review', icon: 'review', roles: MANAGER_ROLES },
      { label: 'My tasks', path: '/tasks/mine', icon: 'tasks', roles: TASK_OWNERS },
      { label: 'Search', path: '/search', icon: 'search', roles: MEETING_ROLES },
      { label: 'Users', path: '/admin/users', icon: 'users', roles: USER_MANAGER_ROLES },
      {
        label: 'Organization settings',
        path: '/admin/settings',
        icon: 'sliders',
        roles: ['CEO'],
      },
      { label: 'Notifications', path: '/notifications', icon: 'bell', roles: MEETING_ROLES },
      { label: 'Profile', path: '/profile', icon: 'profile', roles: [...ROLES] },
    ],
  },
]

/** The sidebar sections for one role, with empty sections removed. */
export function navForRole(role: Role): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => item.roles.includes(role)),
  })).filter((section) => section.items.length > 0)
}

/** Where a user lands after login: the role's dashboard (FR-DB-01). */
export function homePathForRole(role: Role): string {
  return navForRole(role)[0]?.items[0]?.path ?? '/profile'
}
