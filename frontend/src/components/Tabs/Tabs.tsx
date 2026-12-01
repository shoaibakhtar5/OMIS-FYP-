import { useRef, type KeyboardEvent } from 'react'
import { panelId, tabId } from './tabIds'
import styles from './Tabs.module.css'

export interface TabItem<Id extends string> {
  id: Id
  label: string
  /** Small number next to the label, e.g. how many decisions there are. */
  count?: number
}

interface TabsProps<Id extends string> {
  /** Names the group for screen readers, e.g. "Meeting record". */
  label: string
  tabs: TabItem<Id>[]
  value: Id
  onChange: (id: Id) => void
  /** Prefix for element ids, so the panel can point back at its tab. */
  idPrefix: string
}

/**
 * Row of tabs (ARIA tablist). Arrow keys, Home and End move between tabs. The page
 * renders the panel itself with role="tabpanel" and the ids above.
 */
export default function Tabs<Id extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix,
}: TabsProps<Id>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1
    const targets: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }
    const next = targets[event.key]
    if (next === undefined) return
    event.preventDefault()
    onChange(tabs[next].id)
    refs.current[next]?.focus()
  }

  return (
    <div role="tablist" aria-label={label} className={styles.tabs}>
      {tabs.map((tab, index) => {
        const selected = tab.id === value
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[index] = el
            }}
            type="button"
            role="tab"
            id={tabId(idPrefix, tab.id)}
            aria-selected={selected}
            aria-controls={panelId(idPrefix, tab.id)}
            tabIndex={selected ? 0 : -1}
            className={selected ? `${styles.tab} ${styles.selected}` : styles.tab}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
            {tab.count !== undefined && (
              <>
                {' '}
                <span className={styles.count}>{tab.count}</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}
