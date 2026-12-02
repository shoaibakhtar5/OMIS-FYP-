import { useCallback, useState } from 'react'
import { ApiRequestError } from '../../api/errors'
import {
  approveOrganization,
  issueFirstAccountLink,
  listOrganizations,
  reactivateOrganization,
  rejectOrganization,
  suspendOrganization,
} from '../../api/platform'
import Badge, { type BadgeTone } from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import Table, { type TableColumn } from '../../components/Table/Table'
import Textarea from '../../components/Textarea/Textarea'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { formatMeetingDate } from '../../lib/meetings'
import {
  ORGANIZATION_STATUS_LABELS,
  type OrganizationStatus,
  type PasswordLink,
  type PlatformOrganization,
  type User,
} from '../../types'
import PasswordLinkDialog from '../admin/PasswordLinkDialog'
import styles from '../admin/admin.module.css'

const STATUS_TONE: Record<OrganizationStatus, BadgeTone> = {
  PENDING: 'warning',
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  REJECTED: 'neutral',
}

const STATUS_OPTIONS = (Object.keys(ORGANIZATION_STATUS_LABELS) as OrganizationStatus[]).map(
  (status) => ({ value: status, label: ORGANIZATION_STATUS_LABELS[status] }),
)

type Dialog =
  | { kind: 'approve' | 'suspend'; org: PlatformOrganization }
  | { kind: 'reject'; org: PlatformOrganization }
  | { kind: 'link'; user: User; link: PasswordLink; isNew: boolean }

/**
 * Platform Super Admin: organizations and their access requests. Approving
 * a request creates the organization and its CEO account (one-time link);
 * the CEO then adds the organization's users. No meeting content (BR-07).
 */
export default function OrganizationsPage() {
  const { showToast } = useToast()
  const [status, setStatus] = useState<OrganizationStatus | ''>('PENDING')
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')

  const load = useCallback(
    () =>
      listOrganizations({
        status: status || undefined,
        q: search.trim() || undefined,
        pageSize: 200,
      }),
    [status, search],
  )
  const orgs = useAsync(load)

  /** Runs an action, closes the dialog and reloads the list. */
  async function act(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      setDialog(null)
      showToast(done, 'success')
      orgs.reload()
    } catch (err) {
      showToast(err instanceof ApiRequestError ? err.message : 'Something went wrong.', 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function approve(org: PlatformOrganization) {
    setBusy(true)
    try {
      const result = await approveOrganization(org.id)
      orgs.reload()
      showToast(`${org.name} was approved.`, 'success')
      // The CEO's one-time link: e-mailed, or shown here to pass on.
      setDialog({ kind: 'link', user: result.firstAccount, link: result.passwordLink, isNew: true })
    } catch (err) {
      setDialog(null)
      showToast(err instanceof ApiRequestError ? err.message : 'Could not approve.', 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function showFirstAccountLink(org: PlatformOrganization) {
    try {
      const link = await issueFirstAccountLink(org.id)
      const ceo: User = {
        id: '',
        orgId: org.id,
        name: org.contactName,
        email: org.contactEmail,
        role: 'CEO',
        department: null,
        status: 'ACTIVE',
        createdAt: org.createdAt,
        lastLoginAt: null,
      }
      setDialog({ kind: 'link', user: ceo, link, isNew: false })
    } catch (err) {
      showToast(err instanceof ApiRequestError ? err.message : 'Could not create a link.', 'danger')
    }
  }

  const columns: TableColumn<PlatformOrganization>[] = [
    {
      key: 'name',
      header: 'Organization',
      render: (o) => (
        <div className={styles.person}>
          <span>
            <strong>{o.name}</strong>
            <br />
            <span className={styles.muted}>
              {o.contactName} · {o.contactEmail}
            </span>
            {o.message && (
              <>
                <br />
                <span className={styles.muted}>“{o.message}”</span>
              </>
            )}
            {o.rejectionReason && (
              <>
                <br />
                <span className={styles.muted}>Rejected: {o.rejectionReason}</span>
              </>
            )}
          </span>
        </div>
      ),
    },
    { key: 'users', header: 'Users', render: (o) => o.userCount },
    { key: 'requested', header: 'Requested', render: (o) => formatMeetingDate(o.createdAt) },
    {
      key: 'status',
      header: 'Status',
      render: (o) => (
        <Badge tone={STATUS_TONE[o.status]}>{ORGANIZATION_STATUS_LABELS[o.status]}</Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (o) => (
        <div className={styles.rowActions}>
          {o.status === 'PENDING' && (
            <>
              <Button
                size="sm"
                onClick={() => setDialog({ kind: 'approve', org: o })}
                aria-label={`Approve ${o.name}`}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className={styles.dangerText}
                onClick={() => {
                  setReason('')
                  setDialog({ kind: 'reject', org: o })
                }}
                aria-label={`Reject ${o.name}`}
              >
                Reject
              </Button>
            </>
          )}
          {o.status === 'ACTIVE' && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void showFirstAccountLink(o)}
                aria-label={`First account link for ${o.name}`}
              >
                First account link
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className={styles.dangerText}
                onClick={() => setDialog({ kind: 'suspend', org: o })}
                aria-label={`Suspend ${o.name}`}
              >
                Suspend
              </Button>
            </>
          )}
          {o.status === 'SUSPENDED' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void act(() => reactivateOrganization(o.id), `${o.name} is active again.`)
              }
              aria-label={`Reactivate ${o.name}`}
            >
              Reactivate
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div>
      <PageHeader eyebrow="OMIS platform" title="Organizations" />
      <section className={styles.card} aria-label="Organizations">
        <div className={styles.toolbar}>
          <Input
            label="Search"
            type="search"
            placeholder="Organization, contact or e-mail"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            label="Status"
            placeholder="All organizations"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(event) => setStatus(event.target.value as OrganizationStatus | '')}
          />
        </div>
        {orgs.error ? (
          <Notice tone="danger">Could not load the organizations.</Notice>
        ) : !orgs.data ? (
          <p className={styles.muted} role="status">
            Loading organizations…
          </p>
        ) : (
          <>
            <p className={styles.count} aria-live="polite">
              {orgs.data.total} {orgs.data.total === 1 ? 'organization' : 'organizations'}
            </p>
            <Table
              caption="Organizations, newest request first"
              columns={columns}
              rows={orgs.data.items}
              getRowKey={(o) => o.id}
              emptyMessage={
                status === 'PENDING' ? 'No requests are waiting.' : 'No organizations match.'
              }
            />
          </>
        )}
      </section>

      {dialog?.kind === 'approve' && (
        <ConfirmDialog
          open
          title={`Approve ${dialog.org.name}?`}
          confirmLabel="Approve"
          busy={busy}
          onConfirm={() => void approve(dialog.org)}
          onCancel={() => setDialog(null)}
        >
          This creates the organization and a CEO account for {dialog.org.contactName} (
          {dialog.org.contactEmail}). They get a one-time link to set their password and then add
          the organization&apos;s users.
        </ConfirmDialog>
      )}

      {dialog?.kind === 'reject' && (
        <ConfirmDialog
          open
          danger
          title={`Reject ${dialog.org.name}?`}
          confirmLabel="Reject request"
          busy={busy}
          onConfirm={() =>
            void act(
              () => rejectOrganization(dialog.org.id, { reason: reason.trim() || undefined }),
              `The request from ${dialog.org.name} was rejected.`,
            )
          }
          onCancel={() => setDialog(null)}
        >
          <p>Nothing is created, and the request stays in the list as rejected.</p>
          <Textarea
            label="Reason (optional)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
          />
        </ConfirmDialog>
      )}

      {dialog?.kind === 'suspend' && (
        <ConfirmDialog
          open
          danger
          title={`Suspend ${dialog.org.name}?`}
          confirmLabel="Suspend"
          busy={busy}
          onConfirm={() =>
            void act(() => suspendOrganization(dialog.org.id), `${dialog.org.name} was suspended.`)
          }
          onCancel={() => setDialog(null)}
        >
          Its {dialog.org.userCount} {dialog.org.userCount === 1 ? 'user' : 'users'} can no longer
          sign in until you reactivate it. No data is deleted.
        </ConfirmDialog>
      )}

      {dialog?.kind === 'link' && (
        <PasswordLinkDialog
          user={dialog.user}
          link={dialog.link}
          isNew={dialog.isNew}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}
