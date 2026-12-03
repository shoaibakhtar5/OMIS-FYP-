import { MANAGER_ROLES, MEETING_ROLES, ROLES, USER_MANAGER_ROLES, type Role } from '../types'

/*
  The one access table of the app: which roles may open each screen (SRS
  Table 15 with the platform model, docs/ISSUES.md #23). The route guards
  and the sidebar menu both read it, so they cannot disagree.
  - Super Admin: runs the OMIS platform and belongs to no organization, so
    only the platform screens and their profile; never meeting content (BR-07).
  - CEO: everything in the organization, including users, settings and the
    organization audit log.
  - HR Manager: a manager role (schedule, upload, review own meetings) plus
    user management. Meeting content only for meetings they took part in,
    which the server checks per meeting.
  - Project Manager, Marketing Manager: meetings, uploads and tasks.
  - Employee: their own meetings and tasks.
  This only shapes the screens; the server checks every request (RBAC).
*/
export const ROUTE_ACCESS = {
  '/dashboard': MEETING_ROLES,
  '/meetings': MEETING_ROLES,
  '/meetings/new': MANAGER_ROLES,
  '/uploads/new': MANAGER_ROLES,
  '/meetings/:meetingId/edit': MANAGER_ROLES,
  '/meetings/:meetingId': MEETING_ROLES,
  '/meetings/:meetingId/speakers': MANAGER_ROLES,
  '/meetings/:meetingId/join': MEETING_ROLES,
  '/meetings/:meetingId/live': MEETING_ROLES,
  '/tasks/review': MANAGER_ROLES,
  '/tasks/mine': MEETING_ROLES,
  '/search': MEETING_ROLES,
  '/notifications': MEETING_ROLES,
  '/admin/users': USER_MANAGER_ROLES,
  '/admin/settings': ['CEO'],
  '/admin/audit-log': ['CEO'],
  '/profile': [...ROLES],
  '/platform/organizations': ['SUPER_ADMIN'],
  '/platform/audit-log': ['SUPER_ADMIN'],
} satisfies Record<string, Role[]>

export type AppPath = keyof typeof ROUTE_ACCESS

/** True when the role may open the screen at this route pattern. */
export function canOpen(role: Role, path: AppPath): boolean {
  return (ROUTE_ACCESS[path] as Role[]).includes(role)
}

/** Every route pattern the role may open, in table order. */
export function allowedRoutes(role: Role): AppPath[] {
  return (Object.keys(ROUTE_ACCESS) as AppPath[]).filter((path) => canOpen(role, path))
}
