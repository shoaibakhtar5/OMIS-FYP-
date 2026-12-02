import { useMemo, useState } from 'react'
import { ApiRequestError } from '../../api/errors'
import { issuePasswordLink, listAllUsers, updateUser } from '../../api/users'
import Avatar from '../../components/Avatar/Avatar'
import Badge, { type BadgeTone } from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import Table, { type TableColumn } from '../../components/Table/Table'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import {
  ORG_ROLES,
  ROLE_LABELS,
  USER_STATUS_LABELS,
  type PasswordLink,
  type User,
  type UserStatus,
} from '../../types'
import styles from './admin.module.css'
import PasswordLinkDialog from './PasswordLinkDialog'
import UserFormModal from './UserFormModal'

const STATUS_TONE: Record<UserStatus, BadgeTone> = {
  ACTIVE: 'success',
  INVITED: 'warning',
  DEACTIVATED: 'neutral',
}

const ROLE_FILTER_OPTIONS = ORG_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** Which dialog is open: add/edit form, a confirmation, or a one-time password link. */
type Dialog =
  | { kind: 'form'; user: User | null }
  | { kind: 'confirm'; user: User; action: 'deactivate' | 'reactivate' }
  | { kind: 'link'; user: User; link: PasswordLink; isNew: boolean }
  | null

/**
 * SC-11 User management of an organization, for its CEO and HR Manager.
 * Only the CEO manages CEO accounts; the organization keeps an active CEO.
 */
export default function UsersPage() {
  const { user: me } = useCurrentUser()
  const { showToast } = useToast()
  const { data: users, error, loading, setData, reload } = useAsync(listAllUsers)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [busy, setBusy] = useState(false)

  const visible = useMemo(() => {
    const text = search.trim().toLowerCase()
    return (users ?? []).filter(
      (u) =>
        (!roleFilter || u.role === roleFilter) &&
        (!text || u.name.toLowerCase().includes(text) || u.email.toLowerCase().includes(text)),
    )
  }, [users, search, roleFilter])

  /** Puts a changed or new user into the list without reloading it. */
  function replaceUser(saved: User) {
    setData((current) => {
      const list = current ?? []
      return list.some((u) => u.id === saved.id)
        ? list.map((u) => (u.id === saved.id ? saved : u))
        : [...list, saved]
    })
  }

  async function confirmStatusChange(target: User, action: 'deactivate' | 'reactivate') {
    setBusy(true)
    try {
      const saved = await updateUser(target.id, {
        status: action === 'deactivate' ? 'DEACTIVATED' : 'ACTIVE',
      })
      replaceUser(saved)
      showToast(
        action === 'deactivate'
          ? `${target.name} was deactivated.`
          : `${target.name} can log in again.`,
        'success',
      )
      setDialog(null)
    } catch (err) {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Could not change the user.',
        'danger',
      )
    } finally {
      setBusy(false)
    }
  }

  /** UC-05 1.b: a new one-time link to set a password. */
  async function showPasswordLink(target: User) {
    try {
      const link = await issuePasswordLink(target.id)
      setDialog({ kind: 'link', user: target, link, isNew: false })
    } catch (err) {
      showToast(err instanceof ApiRequestError ? err.message : 'Could not create a link.', 'danger')
    }
  }

  const columns: TableColumn<User>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (u) => (
        <div className={styles.person}>
          <Avatar name={u.name} />
          <div>
            <div className={styles.personName}>
              {u.name}
              {u.id === me?.id && <span className={styles.you}> (you)</span>}
            </div>
            <div className={styles.personEmail}>{u.email}</div>
          </div>
        </div>
      ),
    },
    { key: 'role', header: 'Role', render: (u) => ROLE_LABELS[u.role] },
    { key: 'department', header: 'Department', render: (u) => u.department ?? '—' },
    {
      key: 'status',
      header: 'Status',
      render: (u) => {
        return <Badge tone={STATUS_TONE[u.status]}>{USER_STATUS_LABELS[u.status]}</Badge>
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (u) =>
        // Only the CEO manages CEO accounts (the HR Manager sees them read-only).
        u.role === 'CEO' && me?.role !== 'CEO' ? (
          <span className={styles.muted}>Managed by the CEO</span>
        ) : (
          <div className={styles.rowActions}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setDialog({ kind: 'form', user: u })}
              aria-label={`Edit ${u.name}`}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void showPasswordLink(u)}
              aria-label={`Password link for ${u.name}`}
            >
              Password link
            </Button>
            {u.id !== me?.id &&
              (u.status !== 'DEACTIVATED' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className={styles.dangerText}
                  onClick={() => setDialog({ kind: 'confirm', user: u, action: 'deactivate' })}
                  aria-label={`Deactivate ${u.name}`}
                >
                  Deactivate
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDialog({ kind: 'confirm', user: u, action: 'reactivate' })}
                  aria-label={`Reactivate ${u.name}`}
                >
                  Reactivate
                </Button>
              ))}
          </div>
        ),
    },
  ]

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={me?.organizationName ?? 'Your organization'}
        title="Users"
        actions={
          <Button onClick={() => setDialog({ kind: 'form', user: null })}>+ Add user</Button>
        }
      />

      <section className={styles.card}>
        <div className={styles.toolbar}>
          <Input
            label="Search"
            type="search"
            placeholder="Name or e-mail address"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            label="Role"
            placeholder="All roles"
            options={ROLE_FILTER_OPTIONS}
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
          />
          <p className={styles.count} aria-live="polite">
            {users ? `${visible.length} of ${users.length} users` : ''}
          </p>
        </div>

        {error ? (
          <Notice tone="danger">
            Could not load the users.{' '}
            <button type="button" className={styles.inlineButton} onClick={reload}>
              Try again
            </button>
          </Notice>
        ) : loading && !users ? (
          <p className={styles.muted} role="status">
            Loading users…
          </p>
        ) : (
          <Table
            caption="Users of the organization"
            columns={columns}
            rows={visible}
            getRowKey={(u) => u.id}
            emptyMessage="No users match the search."
          />
        )}
      </section>

      {dialog?.kind === 'form' && me && (
        <UserFormModal
          user={dialog.user}
          takenEmails={(users ?? []).map((u) => u.email)}
          currentUserId={me.id}
          currentUserRole={me.role}
          onClose={() => setDialog(null)}
          onSaved={(saved, link) => {
            replaceUser(saved)
            if (link && !link.emailSent) {
              // UC-04 step 3: without e-mail the CEO or HR Manager passes the link on.
              setDialog({ kind: 'link', user: saved, link, isNew: true })
            } else {
              setDialog(null)
            }
            showToast(link ? `${saved.name} was invited.` : `${saved.name} was updated.`, 'success')
          }}
        />
      )}

      {dialog?.kind === 'link' && (
        <PasswordLinkDialog
          user={dialog.user}
          link={dialog.link}
          isNew={dialog.isNew}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'confirm' && (
        <ConfirmDialog
          open
          title={
            dialog.action === 'deactivate'
              ? `Deactivate ${dialog.user.name}?`
              : `Reactivate ${dialog.user.name}?`
          }
          confirmLabel={dialog.action === 'deactivate' ? 'Deactivate' : 'Reactivate'}
          danger={dialog.action === 'deactivate'}
          busy={busy}
          onCancel={() => setDialog(null)}
          onConfirm={() => void confirmStatusChange(dialog.user, dialog.action)}
        >
          {dialog.action === 'deactivate'
            ? 'They will be signed out and cannot log in until they are reactivated. Their meetings, tasks and history are kept.'
            : 'They will be able to log in again with their existing password.'}
        </ConfirmDialog>
      )}
    </div>
  )
}
