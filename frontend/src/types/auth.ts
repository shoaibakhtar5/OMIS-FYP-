import type { Id, ISODate } from './common'

/** The six OMIS roles, exactly as the backend sends them (FR-UM-08). */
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

/**
 * Roles inside a customer organization. The Super Admin runs the OMIS
 * platform itself and is never an account of an organization.
 */
export const ORG_ROLES: Role[] = [
  'CEO',
  'PROJECT_MANAGER',
  'EMPLOYEE',
  'HR_MANAGER',
  'MARKETING_MANAGER',
]

/**
 * Who manages an organization's accounts: the CEO and the HR Manager. Only
 * the CEO creates or changes CEO accounts and edits the organization
 * settings; the organization keeps at least one active CEO.
 */
export const USER_MANAGER_ROLES: Role[] = ['CEO', 'HR_MANAGER']

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

/**
 * Account state (data model, table users).
 * INVITED: created by the Super Admin, no password set yet, cannot log in.
 */
export type UserStatus = 'INVITED' | 'ACTIVE' | 'DEACTIVATED'

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  INVITED: 'Invited',
  ACTIVE: 'Active',
  DEACTIVATED: 'Deactivated',
}

export interface Organization {
  id: Id
  name: string
}

export interface User {
  id: Id
  /**
   * The organization the user belongs to; all their data is filtered by it.
   * Null for the Super Admin, who runs the OMIS platform and belongs to no
   * customer organization.
   */
  orgId: Id | null
  name: string
  email: string
  role: Role
  /** Optional team name, e.g. "Engineering". */
  department: string | null
  status: UserStatus
  createdAt: ISODate
  lastLoginAt: ISODate | null
  /**
   * Only on the signed-in user's own profile (GET /users/me, schema Profile),
   * for the header (UI-01). Optional until the server sends it; null for
   * the platform Super Admin.
   */
  organizationName?: string | null
  /**
   * Only on the own profile: the organization's recording notice (its
   * settings, UC-06), shown before joining a meeting and when uploading
   * (BR-05). Other users cannot read the settings, so it comes with the
   * profile. Null for the Super Admin; optional until the server sends it.
   */
  consentText?: string | null
}

/** One row of GET /users/directory: what pickers need, no e-mail address. */
export interface DirectoryEntry {
  id: Id
  name: string
  role: Role
  department: string | null
}

export interface LoginRequest {
  email: string
  password: string
}

/**
 * EP-01: an organization asks to join OMIS. Nothing is created yet: the
 * platform Super Admin approves the request, which creates the organization
 * and its first account, a CEO, for the contact person.
 */
export interface OrganizationAccessRequest {
  organizationName: string
  /** The person who will become the organization's CEO account. */
  contactName: string
  contactEmail: string
  /** Optional note to the Super Admin, e.g. the size of the organization. */
  message?: string
}

export interface OrganizationAccessRequestResult {
  status: 'PENDING'
}

export interface RefreshRequest {
  refreshToken: string
}

export interface LogoutRequest {
  refreshToken: string
}

/** Returned by login, registration and refresh. */
export interface TokenPair {
  /** Short-lived (30 minutes). Sent as "Authorization: Bearer <token>". */
  accessToken: string
  /** Long-lived (7 days). Only used to get a new access token. */
  refreshToken: string
  /** Seconds until the access token expires. */
  expiresIn: number
}

/** EP-05: the response is the same whether or not the address is registered. */
export interface PasswordResetRequest {
  email: string
}

/** EP-06: sets a password with a reset link or an invitation link. */
export interface PasswordResetConfirm {
  token: string
  password: string
}

/** A one-time link to set a password (FR-UM-10), valid 30 minutes. */
export interface PasswordLink {
  /** Null when the link was e-mailed: the server does not show it again. */
  link: string | null
  expiresAt: ISODate
  /** False when e-mail is not configured: the Super Admin passes the link on. */
  emailSent: boolean
}

/** Super Admin adds a user (UC-04). The account starts as INVITED. */
export interface CreateUserRequest {
  name: string
  email: string
  role: Role
  department?: string | null
}

export interface CreateUserResponse {
  user: User
  passwordLink: PasswordLink
}

/** EP-08: change role or status (deactivate / reactivate), name or department. */
export interface UpdateUserRequest {
  name?: string
  role?: Role
  department?: string | null
  status?: 'ACTIVE' | 'DEACTIVATED'
}

/** EP-11: a user edits their own profile (FR-UM-14). */
export interface UpdateProfileRequest {
  name?: string
  department?: string | null
  currentPassword?: string
  newPassword?: string
}
