import type { ReactNode } from 'react'
import { Link } from 'react-router'
import Badge from '../../components/Badge/Badge'
import { formatMeetingDate, meetingBadge, processingLabel } from '../../lib/meetings'
import { dueState, formatDue, taskBadge } from '../../lib/tasks'
import type { MeetingSummary, TaskSummary } from '../../types'
import styles from './dashboard.module.css'

interface StatCardProps {
  label: string
  value: number | string
  note?: string
  /** Red number when something needs attention. */
  alert?: boolean
}

/** One headline number, like "Overdue 4". */
export function StatCard({ label, value, note, alert = false }: StatCardProps) {
  return (
    <div className={styles.stat} role="group" aria-label={label}>
      <span className={styles.statLabel}>{label}</span>
      <span className={alert ? `${styles.statValue} ${styles.alert}` : styles.statValue}>
        {value}
      </span>
      {note && <span className={styles.statNote}>{note}</span>}
    </div>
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

/** Meetings with date and status; the title opens the meeting record. */
export function MeetingRows({ meetings, empty }: { meetings: MeetingSummary[]; empty: string }) {
  if (meetings.length === 0) return <p className={styles.muted}>{empty}</p>
  return (
    <ul className={styles.rows}>
      {meetings.map((m) => {
        const status = statusOf(m)
        return (
          <li key={m.id} className={styles.row}>
            <div className={styles.rowMain}>
              <Link className={styles.rowTitle} to={`/meetings/${m.id}`}>
                {m.title}
              </Link>
              <span className={styles.muted}>{formatMeetingDate(m.scheduledStart)}</span>
            </div>
            <Badge tone={status.tone}>{status.label}</Badge>
          </li>
        )
      })}
    </ul>
  )
}

interface TaskRowsProps {
  tasks: (TaskSummary & { owner?: { name: string } })[]
  empty: string
}

/** Tasks with due date; overdue dates are red. */
export function TaskRows({ tasks, empty }: TaskRowsProps) {
  if (tasks.length === 0) return <p className={styles.muted}>{empty}</p>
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
                {t.title}
              </Link>
              <span className={styles.muted}>
                {t.meetingTitle}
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
