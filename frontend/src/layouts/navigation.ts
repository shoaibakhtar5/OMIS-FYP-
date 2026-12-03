import { canOpen, type AppPath } from '../routes/access'
import type { Role } from '../types'
import type { IconName } from './icons'

export interface NavItem {
  label: string
  path: AppPath
  icon: IconName
  /**
   * Roles that may open the page but do not get a menu link for it. Who may
   * open it comes from the access table (routes/access.ts).
   */
  hiddenFor?: Role[]
}

export interface NavSection {
  /** Optional heading; the wireframes use one plain list. */
  title?: string
  items: NavItem[]
}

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
  A role sees an item when the access table lets it open the page. The CEO
  schedules from the Meetings page and has no tasks of their own, so those
  two links are hidden for them. The server enforces access (RBAC).
*/
export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { label: 'Organizations', path: '/platform/organizations', icon: 'building' },
      { label: 'Audit log', path: '/platform/audit-log', icon: 'audit' },
      { label: 'Dashboard', path: '/dashboard', icon: 'dashboard' },
      { label: 'Meetings', path: '/meetings', icon: 'meetings' },
      { label: 'Schedule meeting', path: '/meetings/new', icon: 'plus', hiddenFor: ['CEO'] },
      { label: 'Upload recording', path: '/uploads/new', icon: 'upload' },
      { label: 'Review queue', path: '/tasks/review', icon: 'review' },
      { label: 'My tasks', path: '/tasks/mine', icon: 'tasks', hiddenFor: ['CEO'] },
      { label: 'Search', path: '/search', icon: 'search' },
      { label: 'Users', path: '/admin/users', icon: 'users' },
      { label: 'Organization settings', path: '/admin/settings', icon: 'sliders' },
      { label: 'Notifications', path: '/notifications', icon: 'bell' },
      { label: 'Profile', path: '/profile', icon: 'profile' },
    ],
  },
]

/** The sidebar sections for one role, with empty sections removed. */
export function navForRole(role: Role): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => canOpen(role, item.path) && !item.hiddenFor?.includes(role),
    ),
  })).filter((section) => section.items.length > 0)
}

/** Where a user lands after login: the role's dashboard (FR-DB-01). */
export function homePathForRole(role: Role): string {
  return navForRole(role)[0]?.items[0]?.path ?? '/profile'
}
