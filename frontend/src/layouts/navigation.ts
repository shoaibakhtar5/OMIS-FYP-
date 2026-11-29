import { MANAGER_ROLES, MEETING_ROLES, ROLES, type Role } from '../types'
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

const ALL: Role[] = [...ROLES]
const SUPER_ADMIN: Role[] = ['SUPER_ADMIN']
/** Managers who organize meetings, plus employees: everyone with "My tasks". */
const TASK_OWNERS: Role[] = ['PROJECT_MANAGER', 'EMPLOYEE', 'HR_MANAGER', 'MARKETING_MANAGER']
const ORGANIZERS: Role[] = ['PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER']

/*
  Sidebar menu, in the order of SDS Table 51 (menu items by role):
  - CEO: Dashboard, Meetings, Review queue, Search, Notifications, Profile
  - PM, HR, Marketing: Dashboard, Meetings, Schedule meeting, Review queue,
    My tasks, Search, Notifications, Profile
  - Employee: Dashboard, Meetings, My tasks, Search, Notifications, Profile
  - Super Admin: Dashboard, Users, Organization settings, Audit log, Profile
  The server enforces access (RBAC); this list only hides links a role
  cannot use. The CEO schedules from the Meetings page.
*/
export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: 'dashboard', roles: ALL },
      { label: 'Users', path: '/admin/users', icon: 'users', roles: SUPER_ADMIN },
      {
        label: 'Organization settings',
        path: '/admin/settings',
        icon: 'sliders',
        roles: SUPER_ADMIN,
      },
      { label: 'Audit log', path: '/admin/audit-log', icon: 'audit', roles: SUPER_ADMIN },
      { label: 'Meetings', path: '/meetings', icon: 'meetings', roles: MEETING_ROLES },
      { label: 'Schedule meeting', path: '/meetings/new', icon: 'plus', roles: ORGANIZERS },
      { label: 'Review queue', path: '/tasks/review', icon: 'review', roles: MANAGER_ROLES },
      { label: 'My tasks', path: '/tasks/mine', icon: 'tasks', roles: TASK_OWNERS },
      { label: 'Search', path: '/search', icon: 'search', roles: MEETING_ROLES },
      { label: 'Notifications', path: '/notifications', icon: 'bell', roles: ALL },
      { label: 'Profile', path: '/profile', icon: 'profile', roles: ALL },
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
