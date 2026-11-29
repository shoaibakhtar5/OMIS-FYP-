import type { Id, ISODate } from './common'

/** The six OMIS roles, exactly as the backend sends them. */
export const ROLES = [
  'SUPER_ADMIN',
  'CEO',
  'PROJECT_MANAGER',
  'EMPLOYEE',
  'HR_MANAGER',
  'MARKETING_MANAGER',
] as const

export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  CEO: 'CEO',
  PROJECT_MANAGER: 'Project Manager',
  EMPLOYEE: 'Employee',
  HR_MANAGER: 'HR Manager',
  MARKETING_MANAGER: 'Marketing Manager',
}

/**
 * Roles that take part in meetings (SRS Table 15). Everyone except the
 * Super Admin, who manages the system but never reads meeting content.
 * Which meetings each user sees is decided per meeting on the server.
 */
export const MEETING_ROLES: Role[] = [
  'CEO',
  'PROJECT_MANAGER',
  'EMPLOYEE',
  'HR_MANAGER',
  'MARKETING_MANAGER',
]

/**
 * Manager roles (BR-15): they schedule meetings and become the organizer.
 * The reviewers of a meeting's tasks are its organizer and the CEO (BR-03),
 * so these are also the roles that can open the review queue.
 */
export const MANAGER_ROLES: Role[] = ['CEO', 'PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER']

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export interface Organization {
  id: Id
  name: string
}

export interface User {
  id: Id
  /** Every user belongs to one organization; all data is filtered by it. */
  orgId: Id
  name: string
  email: string
  role: Role
  /** Optional team name, e.g. "Engineering". */
  department: string | null
  /** Deactivated users cannot sign in. Users are never hard-deleted. */
  active: boolean
  /** Invited but has not set a password yet, so cannot sign in. */
  invitationPending: boolean
  createdAt: ISODate
}

export type UserStatus = 'ACTIVE' | 'INVITED' | 'DEACTIVATED'

/** The status shown in the user table. */
export function userStatus(user: Pick<User, 'active' | 'invitationPending'>): UserStatus {
  if (!user.active) return 'DEACTIVATED'
  return user.invitationPending ? 'INVITED' : 'ACTIVE'
}

export interface LoginRequest {
  email: string
  password: string
}

/** Registers a new organization together with its first user, the Super Admin. */
export interface RegisterRequest {
  organizationName: string
  name: string
  email: string
  password: string
}

export interface RefreshRequest {
  refreshToken: string
}

export interface LogoutRequest {
  refreshToken: string
}

/** Returned by login, register and refresh. */
export interface TokenPair {
  /** Short-lived (30 minutes). Sent as "Authorization: Bearer <token>". */
  accessToken: string
  /** Long-lived (7 days). Only used to get a new access token. */
  refreshToken: string
  /** Seconds until the access token expires. */
  expiresIn: number
}

/**
 * Super Admin adds a user. The server e-mails a one-time link; the user is
 * "Invited" until they set a password.
 */
export interface CreateUserRequest {
  name: string
  email: string
  role: Role
  department?: string | null
}

export interface UpdateUserRequest {
  name?: string
  role?: Role
  department?: string | null
}
