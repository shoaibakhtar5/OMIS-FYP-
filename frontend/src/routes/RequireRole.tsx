import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { homePathForRole } from '../layouts/navigation'
import type { Role } from '../types'

interface RequireRoleProps {
  /** Roles allowed to see the page. Leave out to allow any signed-in user. */
  roles?: Role[]
  /** Send other roles to their home page instead of /unauthorized. */
  otherRolesGoHome?: boolean
  children: ReactNode
}

/**
 * Route guard.
 * - Signed out: redirect to /login (and remember the page to come back to).
 * - Wrong role: redirect to /unauthorized, or to the role's home page
 *   when `otherRolesGoHome` is set (the dashboard for the Super Admin).
 * This only protects the UI. The server must still check every request (RBAC).
 */
export default function RequireRole({ roles, otherRolesGoHome, children }: RequireRoleProps) {
  const { user, checking } = useCurrentUser()
  const location = useLocation()

  if (checking) {
    return (
      <p role="status" className="visually-hidden">
        Checking your session
      </p>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={otherRolesGoHome ? homePathForRole(user.role) : '/unauthorized'} replace />
  }

  return children
}
