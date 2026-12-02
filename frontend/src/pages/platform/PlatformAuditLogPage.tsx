import { useCallback, useState } from 'react'
import { listOrganizations, listPlatformAuditEvents } from '../../api/platform'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import Table, { type TableColumn } from '../../components/Table/Table'
import { useAsync } from '../../hooks/useAsync'
import type { PlatformAuditEvent } from '../../types'
import styles from '../admin/admin.module.css'

const DAY_MS = 24 * 60 * 60 * 1000

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
]

/** Platform actions first, then the actions recorded inside organizations. */
const ACTIONS = [
  'organization_requested',
  'organization_approved',
  'organization_rejected',
  'organization_suspended',
  'organization_reactivated',
  'password_link_issued',
  'login_succeeded',
  'login_failed',
  'user_invited',
  'role_changed',
  'user_deactivated',
  'settings_changed',
  'recording_uploaded',
  'meeting_deleted',
].map((action) => ({ value: action, label: action }))

/** "29 Nov 10:21" in Pakistan time. */
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Karachi',
})

/** Platform Super Admin: what happened across all organizations (EP-48). */
export default function PlatformAuditLogPage() {
  const [period, setPeriod] = useState('30')
  const [organizationId, setOrganizationId] = useState('')
  const [action, setAction] = useState('')

  const loadOrgs = useCallback(() => listOrganizations({ pageSize: 200 }), [])
  const orgs = useAsync(loadOrgs)
  const orgOptions = (orgs.data?.items ?? []).map((o) => ({ value: o.id, label: o.name }))

  const load = useCallback(
    () =>
      listPlatformAuditEvents({
        organizationId: organizationId || undefined,
        action: action || undefined,
        from:
          period === 'all'
            ? undefined
            : new Date(Date.now() - Number(period) * DAY_MS).toISOString(),
        pageSize: 100,
      }),
    [organizationId, action, period],
  )
  const events = useAsync(load)

  const columns: TableColumn<PlatformAuditEvent>[] = [
    {
      key: 'at',
      header: 'Time',
      render: (e) => (
        <time className={styles.time} dateTime={e.createdAt}>
          {timeFormat.format(new Date(e.createdAt))}
        </time>
      ),
    },
    { key: 'org', header: 'Organization', render: (e) => e.organizationName ?? 'Platform' },
    { key: 'who', header: 'Who', render: (e) => e.actorName ?? 'Unknown' },
    {
      key: 'action',
      header: 'Action',
      render: (e) => <span className={styles.actionCode}>{e.action}</span>,
    },
    { key: 'target', header: 'Object', render: (e) => e.objectLabel },
  ]

  return (
    <div className={styles.page}>
      <PageHeader eyebrow="OMIS platform" title="Audit log" />
      <section className={styles.card} aria-label="Platform audit log">
        <div className={styles.filters}>
          <Select
            label="Period"
            options={PERIODS}
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          />
          <Select
            label="Organization"
            placeholder="All organizations"
            options={orgOptions}
            value={organizationId}
            onChange={(event) => setOrganizationId(event.target.value)}
          />
          <Select
            label="Action"
            placeholder="All actions"
            options={ACTIONS}
            value={action}
            onChange={(event) => setAction(event.target.value)}
          />
        </div>
        {events.error ? (
          <Notice tone="danger">Could not load the audit log.</Notice>
        ) : events.loading && !events.data ? (
          <p className={styles.muted} role="status">
            Loading the audit log…
          </p>
        ) : (
          <Table
            caption="Platform audit log, newest first"
            columns={columns}
            rows={events.data?.items ?? []}
            getRowKey={(e) => e.id}
            emptyMessage="Nothing was recorded for these filters."
          />
        )}
      </section>
    </div>
  )
}
