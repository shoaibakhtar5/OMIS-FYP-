import type { DashboardQuery, SearchQuery } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** EP-35: the dashboard of the caller's role (SRS Table 17). */
export function getDashboard(query: DashboardQuery = {}) {
  return callEndpoint(ENDPOINTS.getDashboard, { input: query })
}

/** EP-36: keyword search over what the caller may see (Extended). */
export function search(query: SearchQuery) {
  return callEndpoint(ENDPOINTS.search, { input: query })
}
