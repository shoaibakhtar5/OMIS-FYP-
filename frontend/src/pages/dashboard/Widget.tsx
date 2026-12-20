import type { ReactNode } from 'react'
import Button from '../../components/Button/Button'
import type { DashboardQuery, DashboardWidgetName, DashboardWidgets } from '../../types'
import styles from './dashboard.module.css'
import { useWidget } from './useWidget'
import { Panel } from './widgets'

type Query = Omit<DashboardQuery, 'widget'>

/** What a widget card needs from the loaded data. */
export interface WidgetState<T> {
  data: T | null
  error: unknown
  loading: boolean
  reload: () => void
}

interface WidgetPanelProps<T> {
  title: string
  /** The loaded data, from useWidget. */
  state: WidgetState<T>
  /** Shown when there is nothing to show (FR-DB-07). */
  empty: string
  /** When the data counts as "nothing". Default: an empty list. */
  isEmpty?: (data: T) => boolean
  /** A link in the widget's header, e.g. "View all". */
  action?: ReactNode
  /** Controls above the content, e.g. a date filter. */
  filters?: ReactNode
  /** Extra class, e.g. the widget's place in the CEO grid. */
  className?: string
  children: (data: T) => ReactNode
}

const noItems = (data: unknown) => Array.isArray(data) && data.length === 0

/**
 * The card of one widget with its loading, empty and error states. A
 * failure here never stops the other widgets (FR-DB-07).
 */
export function WidgetPanel<T>({
  title,
  state,
  empty,
  isEmpty = noItems,
  action,
  filters,
  className,
  children,
}: WidgetPanelProps<T>) {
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
    <Panel title={title} action={action} className={className}>
      {filters}
      {body}
    </Panel>
  )
}

interface WidgetProps<K extends DashboardWidgetName> extends Omit<
  WidgetPanelProps<DashboardWidgets[K]>,
  'state'
> {
  /** Which part of GET /dashboard this widget shows. */
  name: K
  query: Query
}

/** One dashboard widget (SC-03) that loads its own data. */
export default function Widget<K extends DashboardWidgetName>({
  name,
  query,
  ...panel
}: WidgetProps<K>) {
  const state = useWidget(name, query)
  return <WidgetPanel {...panel} state={state} />
}
