import type { OrganizationQuery, PlatformAuditQuery, RejectOrganizationRequest } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/*
  The OMIS platform, for the Super Admin only (EP-43 to EP-48): access
  requests, organizations and the platform audit log. Never meeting content.
*/

export function listOrganizations(query: OrganizationQuery = {}) {
  return callEndpoint(ENDPOINTS.listOrganizations, { input: query })
}

/** Creates the organization and its CEO account; returns the CEO's one-time link. */
export function approveOrganization(id: string) {
  return callEndpoint(ENDPOINTS.approveOrganization, { params: { id } })
}

export function rejectOrganization(id: string, input: RejectOrganizationRequest = {}) {
  return callEndpoint(ENDPOINTS.rejectOrganization, { params: { id }, input })
}

export function suspendOrganization(id: string) {
  return callEndpoint(ENDPOINTS.suspendOrganization, { params: { id } })
}

export function reactivateOrganization(id: string) {
  return callEndpoint(ENDPOINTS.reactivateOrganization, { params: { id } })
}

/** A new one-time link for the organization's first account (its first CEO). */
export function issueFirstAccountLink(id: string) {
  return callEndpoint(ENDPOINTS.issueFirstAccountLink, { params: { id } })
}

export function listPlatformAuditEvents(query: PlatformAuditQuery = {}) {
  return callEndpoint(ENDPOINTS.listPlatformAuditEvents, { input: query })
}
