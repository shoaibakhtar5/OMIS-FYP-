import type { ReactNode } from 'react'
import { Link } from 'react-router'
import Badge from '../../components/Badge/Badge'
import { formatMeetingDate, meetingBadge, processingLabel } from '../../lib/meetings'
import { dueState, formatDue, taskBadge } from '../../lib/tasks'
import type { MeetingSummary, TaskSummary } from '../../types'
import styles from './dashboard.module.css'

interface CountProps {
  value: number
  note: string
  /** Red number when something needs attention. */
  alert?: boolean
}

/** One headline number inside a widget, like "4 tasks wait for review". */
export function Count({ value, note, alert = false }: CountProps) {
  return (
    <p className={styles.count}>
      <span className={alert ? `${styles.statValue} ${styles.alert}` : styles.statValue}>
        {value}
      </span>
      <span className={styles.muted}>{note}</span>
    </p>
  )
}

interface PanelProps {
  title: string
  action?: ReactNode
  children: ReactNode
}

/** A titled card on the dashboard. */
export function Panel({ title, action, children }: PanelProps) {
  return (
    <section className={styles.panel} aria-label={title}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function statusOf(m: MeetingSummary) {
  return m.processingStatus
    ? processingLabel({
        status: m.status,
        recording: { id: '', source: 'LIVE', status: m.processingStatus, failedStage: null },
      })
    : meetingBadge(m.status)
}

/**
 * Meetings with date and status; the title opens the meeting record
 * (FR-DB-06). A live meeting gets a Join link.
 */
export function MeetingRows({ meetings }: { meetings: MeetingSummary[] }) {
  return (
    <ul className={styles.rows}>
      {meetings.map((m) => {
        const status = statusOf(m)
        return (
          <li key={m.id} className={styles.row}>
            <div className={styles.rowMain}>
              <Link className={styles.rowTitle} to={`/meetings/${m.id}`}>
                <bdi>{m.title}</bdi>
              </Link>
              <span className={styles.muted}>{formatMeetingDate(m.scheduledStart)}</span>
            </div>
            {m.status === 'IN_PROGRESS' && (
              <Link to={`/meetings/${m.id}/join`} aria-label={`Join ${m.title}`}>
                Join
              </Link>
            )}
            <Badge tone={status.tone}>{status.label}</Badge>
          </li>
        )
      })}
    </ul>
  )
}

/** Tasks with due date; overdue dates are red. Each opens its meeting's tasks. */
export function TaskRows({ tasks }: { tasks: (TaskSummary & { owner?: { name: string } })[] }) {
  return (
    <ul className={styles.rows}>
      {tasks.map((t) => {
        const badge = t.overdue
          ? { label: 'Overdue', tone: 'danger' as const }
          : taskBadge(t.status)
        const due = dueState(t.dueDate, t.status)
        return (
          <li key={t.id} className={styles.row}>
            <div className={styles.rowMain}>
              <Link className={styles.rowTitle} to={`/meetings/${t.meetingId}?tab=tasks`}>
                <bdi>{t.title}</bdi>
              </Link>
              <span className={styles.muted}>
                <bdi>{t.meetingTitle}</bdi>
                {t.owner && ` · ${t.owner.name}`}
              </span>
            </div>
            {t.dueDate && (
              <span
                className={
                  t.overdue || due === 'overdue'
                    ? styles.overdue
                    : due === 'soon'
                      ? styles.soon
                      : styles.muted
                }
              >
                {formatDue(t.dueDate)}
              </span>
            )}
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </li>
        )
      })}
    </ul>
  )
}
