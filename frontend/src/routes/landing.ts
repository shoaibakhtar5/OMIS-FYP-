import { matchPath } from 'react-router'
import { homePathForRole } from '../layouts/navigation'
import type { Role } from '../types'
import { canOpen, ROUTE_ACCESS, type AppPath } from './access'

/** True when the role may open this address (one of the signed-in routes). */
export function canOpenUrl(url: string, role: Role): boolean {
  const pattern = (Object.keys(ROUTE_ACCESS) as AppPath[]).find((path) => matchPath(path, url))
  return !!pattern && canOpen(role, pattern)
}

/**
 * Where to go after signing in: back to the page the user asked for, but
 * only if their role may open it (it may have been another user's page
 * before a logout). Otherwise the role's home page.
 */
export function landingPath(role: Role, from?: string): string {
  return from && canOpenUrl(from, role) ? from : homePathForRole(role)
}
