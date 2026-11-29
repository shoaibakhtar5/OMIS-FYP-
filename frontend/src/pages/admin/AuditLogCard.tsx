import { useCallback, useState } from 'react'
import { listAuditLog } from '../../api/admin'
import { listAllUsers } from '../../api/users'
import Notice from '../../components/Notice/Notice'
import Select from '../../components/Select/Select'
import Table, { type TableColumn } from '../../components/Table/Table'
import { useAsync } from '../../hooks/useAsync'
import type { AuditLogEntry } from '../../types'
import styles from './admin.module.css'

const DAY_MS = 24 * 60 * 60 * 1000

const PERIODS = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
]

/** Action names the server records (see the wireframes, SC-12). */
const ACTIONS = [
  'login_succeeded',
  'login_failed',
  'user_invited',
  'role_changed',
  'user_deactivated',
  'user_reactivated',
  'settings_changed',
  'recording_uploaded',
  'recording_deleted',
  'task_approved',
  'task_rejected',
].map((action) => ({ value: action, label: action }))

/** "29 Nov 10:21" in Pakistan time, the same for every viewer. */
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Karachi',
})

interface AuditLogCardProps {
  /** Show only this many rows (the settings page shows a short list). */
  limit?: number
  /** Starting period; the full audit log page starts with all time. */
  defaultPeriod?: string
  /** Heading level of the card title: h2 on its own page, h3 inside another. */
  titleAs?: 'h2' | 'h3'
}

/** Audit log table with period and action filters (SC-12). */
export default function AuditLogCard({
  limit = 50,
  defaultPeriod = '7',
  titleAs: Title = 'h2',
}: AuditLogCardProps) {
  const [period, setPeriod] = useState(defaultPeriod)
  const [action, setAction] = useState('')

  const loadEntries = useCallback(
    () =>
      listAuditLog({
        action: action || undefined,
        since:
          period === 'all'
            ? undefined
            : new Date(Date.now() - Number(period) * DAY_MS).toISOString(),
        pageSize: limit,
      }),
    [action, period, limit],
  )
  const entries = useAsync(loadEntries)
  const users = useAsync(listAllUsers)

  function actorName(entry: AuditLogEntry) {
    if (!entry.actorId) return 'Unknown'
    return users.data?.find((u) => u.id === entry.actorId)?.name ?? entry.actorId
  }

  const columns: TableColumn<AuditLogEntry>[] = [
    {
      key: 'at',
      header: 'Time',
      render: (e) => (
        <time className={styles.time} dateTime={e.at}>
          {timeFormat.format(new Date(e.at))}
        </time>
      ),
    },
    { key: 'who', header: 'Who', render: actorName },
    {
      key: 'action',
      header: 'Action',
      render: (e) => <span className={styles.actionCode}>{e.action}</span>,
    },
    { key: 'target', header: 'Object', render: (e) => e.target },
  ]

  return (
    <section className={styles.card} aria-label="Audit log">
      <div className={styles.cardHeader}>
        <Title className={styles.cardTitle}>Audit log</Title>
        <div className={styles.filters}>
          <Select
            label="Period"
            options={PERIODS}
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          />
          <Select
            label="Action"
            placeholder="All actions"
            options={ACTIONS}
            value={action}
            onChange={(event) => setAction(event.target.value)}
          />
        </div>
      </div>

      {entries.error ? (
        <Notice tone="danger">Could not load the audit log.</Notice>
      ) : entries.loading && !entries.data ? (
        <p className={styles.muted} role="status">
          Loading the audit log…
        </p>
      ) : (
        <Table
          caption="Audit log entries, newest first"
          columns={columns}
          rows={entries.data?.items ?? []}
          getRowKey={(e) => e.id}
          emptyMessage="Nothing was recorded for these filters."
        />
      )}
    </section>
  )
}
