import type { AuditEventQuery, OrgSettings } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

export function getSettings() {
  return callEndpoint(ENDPOINTS.getSettings)
}

export function saveSettings(settings: OrgSettings) {
  return callEndpoint(ENDPOINTS.updateSettings, { input: settings })
}

export function listAuditEvents(query: AuditEventQuery) {
  return callEndpoint(ENDPOINTS.listAuditEvents, { input: query })
}
