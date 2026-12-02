import styles from './Charts.module.css'

/*
  Small charts made with plain HTML and CSS, so the app needs no chart
  library. Every chart shows its numbers as text too (legend, labels or a
  hidden table), so nothing depends on colour alone.
*/

export interface Segment {
  label: string
  value: number
  /** A CSS colour, normally one of the --chart-N tokens in fixed order. */
  color: string
}

/** One bar split into parts, with a legend that carries the numbers. */
export function StackedBar({ label, segments }: { label: string; segments: Segment[] }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0)
  return (
    <figure className={styles.figure}>
      <figcaption className="visually-hidden">{label}</figcaption>
      <div className={styles.stack} aria-hidden="true">
        {total === 0 ? (
          <span className={styles.emptyBar} />
        ) : (
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <span
                key={s.label}
                className={styles.segment}
                style={{ flexGrow: s.value, background: s.color }}
                title={`${s.label}: ${s.value}`}
              />
            ))
        )}
      </div>
      <ul className={styles.legend}>
        {segments.map((s) => (
          <li key={s.label}>
            <span className={styles.dot} style={{ background: s.color }} aria-hidden="true" />
            <span>{s.label}</span>
            <span className={styles.value}>{s.value}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

export interface BarItem {
  label: string
  value: number
  /** Text shown for the value, e.g. "40%". Defaults to the number. */
  display?: string
}

/** Horizontal bars, one per row, labelled on both sides. */
export function BarList({ label, items, max }: { label: string; items: BarItem[]; max?: number }) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value))
  return (
    <figure className={styles.figure}>
      <figcaption className="visually-hidden">{label}</figcaption>
      <ul className={styles.barList}>
        {items.map((item) => (
          <li key={item.label} className={styles.barRow}>
            <span className={styles.barLabel} title={item.label}>
              {item.label}
            </span>
            <span className={styles.track} aria-hidden="true">
              <span
                className={styles.bar}
                style={{ width: `${(item.value / top) * 100}%` }}
                title={`${item.label}: ${item.display ?? item.value}`}
              />
            </span>
            <span className={styles.value}>{item.display ?? item.value}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
