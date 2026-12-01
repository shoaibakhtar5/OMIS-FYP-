import Button from '../Button/Button'
import styles from './Pagination.module.css'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
  /** What the list holds, for the summary, e.g. "meetings". */
  noun: string
}

/** Previous and Next buttons under a paged list (UI-11). Hidden for one page. */
export default function Pagination({ page, pageSize, total, onChange, noun }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return null
  const first = (page - 1) * pageSize + 1
  const last = Math.min(total, page * pageSize)

  return (
    <nav className={styles.pagination} aria-label="Pages">
      <span className={styles.summary} aria-live="polite">
        {first}–{last} of {total} {noun}
      </span>
      <div className={styles.buttons}>
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          Previous
        </Button>
        <span className={styles.page}>
          Page {page} of {pages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  )
}
