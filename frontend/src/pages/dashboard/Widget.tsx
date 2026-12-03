import { useCallback, type ReactNode } from 'react'
import { getDashboardWidget } from '../../api/dashboard'
import Button from '../../components/Button/Button'
import { useAsync } from '../../hooks/useAsync'
import type { DashboardQuery, DashboardWidgetName, DashboardWidgets } from '../../types'
import styles from './dashboard.module.css'
import { Panel } from './widgets'

interface WidgetProps<K extends DashboardWidgetName> {
  /** Which part of GET /dashboard this widget shows. */
  name: K
  title: string
  query: Omit<DashboardQuery, 'widget'>
  /** Shown when there is nothing to show (FR-DB-07). */
  empty: string
  /** When the data counts as "nothing". Default: an empty list. */
  isEmpty?: (data: DashboardWidgets[K]) => boolean
  /** A link in the widget's header, e.g. "View all". */
  action?: ReactNode
  /** Controls above the content, e.g. a date filter. */
  filters?: ReactNode
  children: (data: DashboardWidgets[K]) => ReactNode
}

const noItems = (data: unknown) => Array.isArray(data) && data.length === 0

/**
 * One dashboard widget (SC-03). It loads its own data, so it shows its own
 * loading, empty and error states, and a failure here never stops the other
 * widgets (FR-DB-07).
 */
export default function Widget<K extends DashboardWidgetName>({
  name,
  title,
  query,
  empty,
  isEmpty = noItems,
  action,
  filters,
  children,
}: WidgetProps<K>) {
  const { days, from, to } = query
  const load = useCallback(
    () => getDashboardWidget(name, { days, from, to }),
    [name, days, from, to],
  )
  const state = useAsync(load)

  let body: ReactNode
  if (state.loading) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (state.error || state.data === null) {
    body = (
      <div className={styles.widgetError} role="alert">
        <span>Could not load this part of the dashboard.</span>
        <Button size="sm" variant="secondary" onClick={state.reload} aria-label={`Retry ${title}`}>
          Retry
        </Button>
      </div>
    )
  } else if (isEmpty(state.data)) {
    body = <p className={styles.muted}>{empty}</p>
  } else {
    body = children(state.data)
  }

  return (
    <Panel title={title} action={action}>
      {filters}
      {body}
    </Panel>
  )
}
