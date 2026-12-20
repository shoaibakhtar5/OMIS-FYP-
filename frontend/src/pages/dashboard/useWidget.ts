import { useCallback } from 'react'
import { getDashboardWidget } from '../../api/dashboard'
import { useAsync } from '../../hooks/useAsync'
import type { DashboardQuery, DashboardWidgetName } from '../../types'

/**
 * Loads one part of GET /dashboard (FR-DB-07). Two cards can share the
 * result, so the same data is asked for only once.
 */
export function useWidget<K extends DashboardWidgetName>(
  name: K,
  query: Omit<DashboardQuery, 'widget'>,
) {
  const { days, from, to } = query
  const load = useCallback(
    () => getDashboardWidget(name, { days, from, to }),
    [name, days, from, to],
  )
  return useAsync(load)
}
