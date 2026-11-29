import type { AuditLogQuery, OrgSettings } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

export function getSettings() {
  return callEndpoint(ENDPOINTS.getSettings)
}

export function saveSettings(settings: OrgSettings) {
  return callEndpoint(ENDPOINTS.updateSettings, { input: settings })
}

export function listAuditLog(query: AuditLogQuery) {
  return callEndpoint(ENDPOINTS.getAuditLog, { input: query })
}
