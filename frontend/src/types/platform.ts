import type { AuditEvent, AuditEventQuery } from './admin'
import type { PasswordLink, User } from './auth'
import type { Id, ISODate, PageQuery } from './common'

/*
  The OMIS platform, run by the Super Admin (the owner of the app). An
  organization asks to join (EP-01); the Super Admin approves or rejects
  the request and can suspend an organization later. The Super Admin never
  reads meeting content (BR-07).
*/

/**
 * - PENDING: asked to join, waiting for the Super Admin
 * - ACTIVE: approved; its users can sign in
 * - SUSPENDED: its users cannot sign in until it is reactivated
 * - REJECTED: the request was turned down
 */
export type OrganizationStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED'

export const ORGANIZATION_STATUS_LABELS: Record<OrganizationStatus, string> = {
  PENDING: 'Waiting for approval',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  REJECTED: 'Rejected',
}

/** One organization as the Super Admin sees it: no meeting content. */
export interface PlatformOrganization {
  id: Id
  name: string
  status: OrganizationStatus
  contactName: string
  contactEmail: string
  /** The note sent with the request, if any. */
  message: string | null
  /** Accounts in the organization (0 until approved). */
  userCount: number
  /** When the request arrived. */
  createdAt: ISODate
  /** When it was approved or rejected. */
  decidedAt: ISODate | null
  rejectionReason: string | null
}

export interface OrganizationQuery extends PageQuery {
  status?: OrganizationStatus
  /** Text search in the organization or contact name and e-mail. */
  q?: string
}

/** EP-44: approving creates the organization's first account, a CEO. */
export interface ApproveOrganizationResponse {
  organization: PlatformOrganization
  firstAccount: User
  passwordLink: PasswordLink
}

export interface RejectOrganizationRequest {
  /** Optional; shown to nobody but the platform audit log. */
  reason?: string
}

/** EP-48: audit events of the whole platform, with their organization. */
export interface PlatformAuditEvent extends AuditEvent {
  /** Null for platform events not tied to one organization. */
  organizationId: Id | null
  organizationName: string | null
}

export interface PlatformAuditQuery extends AuditEventQuery {
  organizationId?: Id
}
