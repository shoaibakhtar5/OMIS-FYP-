import { useState, type FormEvent } from 'react'
import { ApiRequestError } from '../../api/errors'
import { inviteUser, updateUser } from '../../api/users'
import Button from '../../components/Button/Button'
import Input from '../../components/Input/Input'
import Modal from '../../components/Modal/Modal'
import Notice from '../../components/Notice/Notice'
import Select from '../../components/Select/Select'
import {
  focusFirstInvalid,
  hasErrors,
  validateUserForm,
  type FormErrors,
  type UserForm,
} from '../../lib/validation'
import { ROLE_LABELS, ROLES, type PasswordLink, type Role, type User } from '../../types'
import styles from './admin.module.css'

const ROLE_OPTIONS = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))

interface UserFormModalProps {
  /** The user to edit, or null to add a new one. */
  user: User | null
  /** E-mail addresses already in use, to catch duplicates early. */
  takenEmails: string[]
  /** The signed-in Super Admin: they cannot change their own role. */
  currentUserId: string
  onClose: () => void
  /** `link` is the one-time password link of a newly invited user, else null. */
  onSaved: (user: User, link: PasswordLink | null) => void
}

/** "Add a user" (SC-11) and "Edit user" in one form. */
export default function UserFormModal({
  user,
  takenEmails,
  currentUserId,
  onClose,
  onSaved,
}: UserFormModalProps) {
  const isNew = user === null
  const isSelf = user?.id === currentUserId
  const [form, setForm] = useState<UserForm>({
    name: user?.name ?? '',
    email: user?.email ?? '',
    role: user?.role ?? '',
    department: user?.department ?? '',
  })
  const [errors, setErrors] = useState<FormErrors<keyof UserForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)

  function update(field: keyof UserForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError('')
    // When editing, the user's own address is not a duplicate.
    const others = takenEmails.filter((email) => email !== user?.email)
    const found = validateUserForm(form, others)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }

    const department = form.department.trim() || null
    setSaving(true)
    try {
      if (isNew) {
        const created = await inviteUser({
          name: form.name.trim(),
          email: form.email.trim(),
          role: form.role as Role,
          department,
        })
        onSaved(created.user, created.passwordLink)
      } else {
        const updated = await updateUser(user.id, {
          name: form.name.trim(),
          role: form.role as Role,
          department,
        })
        onSaved(updated, null)
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        setErrors({ email: 'A user with this e-mail address already exists.' })
      } else {
        setSubmitError(
          error instanceof ApiRequestError ? error.message : 'Could not save. Try again.',
        )
      }
      setSaving(false)
    }
  }

  const formId = isNew ? 'add-user-form' : 'edit-user-form'

  return (
    <Modal
      open
      title={isNew ? 'Add a user' : `Edit ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {isNew ? 'Send invitation' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit} noValidate>
        {submitError && <Notice tone="danger">{submitError}</Notice>}
        <Input
          label="Name"
          value={form.name}
          error={errors.name}
          onChange={(event) => update('name', event.target.value)}
          autoFocus
        />
        <Input
          label="E-mail address"
          type="email"
          value={form.email}
          error={errors.email}
          onChange={(event) => update('email', event.target.value)}
          // The address identifies the account; it is not changed here.
          disabled={!isNew}
        />
        <Select
          label="Role"
          options={ROLE_OPTIONS}
          placeholder="Choose a role"
          value={form.role}
          error={errors.role}
          onChange={(event) => update('role', event.target.value)}
          disabled={isSelf}
        />
        {isSelf && <p className={styles.hint}>You cannot change your own role.</p>}
        <Input
          label="Department (optional)"
          value={form.department}
          error={errors.department}
          onChange={(event) => update('department', event.target.value)}
        />
        {isNew && (
          <Notice tone="info">
            An invitation with a one-time link will be sent. The account is Invited until a password
            is set.
          </Notice>
        )}
      </form>
    </Modal>
  )
}
