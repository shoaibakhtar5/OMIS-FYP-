import type { DashboardQuery, DashboardWidgetName, DashboardWidgets, SearchQuery } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/**
 * EP-35 for one widget of the caller's dashboard (SRS Table 17). Each widget
 * asks for its own part, so one slow or failing widget never holds up the
 * others (FR-DB-07).
 */
export async function getDashboardWidget<K extends DashboardWidgetName>(
  widget: K,
  query: Omit<DashboardQuery, 'widget'> = {},
): Promise<DashboardWidgets[K]> {
  const part = await callEndpoint(ENDPOINTS.getDashboard, { input: { ...query, widget } })
  const data = part[widget]
  if (data === undefined) throw new Error(`The dashboard sent no ${widget}.`)
  return data as DashboardWidgets[K]
}

/** EP-36: keyword search over what the caller may see (Extended). */
export function search(query: SearchQuery) {
  return callEndpoint(ENDPOINTS.search, { input: query })
}
