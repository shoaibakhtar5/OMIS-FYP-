import { matchPath } from 'react-router'
import { homePathForRole } from '../layouts/navigation'
import type { Role } from '../types'
import { APP_ROUTES } from './routeTable'

/** True when the role may open this path (one of the signed-in routes). */
export function canOpen(path: string, role: Role): boolean {
  const route = APP_ROUTES.find((candidate) => matchPath(candidate.path, path))
  return !!route && route.roles.includes(role)
}

/**
 * Where to go after signing in: back to the page the user asked for, but
 * only if their role may open it (it may have been another user's page
 * before a logout). Otherwise the role's home page.
 */
export function landingPath(role: Role, from?: string): string {
  return from && canOpen(from, role) ? from : homePathForRole(role)
}
