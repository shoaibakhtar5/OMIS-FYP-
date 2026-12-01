import { useState, type FormEvent } from 'react'
import { ApiRequestError } from '../../api/errors'
import Button from '../../components/Button/Button'
import Input from '../../components/Input/Input'
import PageHeader from '../../components/PageHeader/PageHeader'
import { useToast } from '../../components/Toast/useToast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import {
  focusFirstInvalid,
  hasErrors,
  passwordChecks,
  validatePasswordChange,
  validateProfile,
  type FormErrors,
  type PasswordChangeForm,
  type ProfileForm,
} from '../../lib/validation'
import { ROLE_LABELS, type User } from '../../types'
import styles from './profile.module.css'

/** Name and department can be changed; e-mail and role only by the Super Admin. */
function DetailsForm({ user }: { user: User }) {
  const { saveProfile } = useCurrentUser()
  const { showToast } = useToast()
  const [form, setForm] = useState<ProfileForm>({
    name: user.name,
    department: user.department ?? '',
  })
  const [errors, setErrors] = useState<FormErrors<keyof ProfileForm>>({})
  const [saving, setSaving] = useState(false)

  function update(field: keyof ProfileForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const found = validateProfile(form)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }

    setSaving(true)
    try {
      // An empty department is sent as "" (not null): the server reads null as "no change".
      await saveProfile({ name: form.name.trim(), department: form.department.trim() })
      showToast('Profile saved.', 'success')
    } catch (err) {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Could not save your profile.',
        'danger',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <Input
        label="Name"
        value={form.name}
        error={errors.name}
        onChange={(event) => update('name', event.target.value)}
        autoComplete="name"
      />
      <Input
        label="E-mail address"
        value={user.email}
        hint="Only the Super Admin can change your e-mail address."
        className={styles.readOnly}
        readOnly
      />
      <Input
        label="Role"
        value={ROLE_LABELS[user.role]}
        hint="Only the Super Admin can change your role."
        className={styles.readOnly}
        readOnly
      />
      <Input
        label="Department"
        value={form.department}
        error={errors.department}
        onChange={(event) => update('department', event.target.value)}
        placeholder="e.g. Engineering"
      />
      <div className={styles.buttons}>
        <Button type="submit" loading={saving}>
          Save profile
        </Button>
      </div>
    </form>
  )
}

const EMPTY_PASSWORDS: PasswordChangeForm = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
}

/** Error codes the server uses for the current password (B-01 and the mock). */
const CURRENT_PASSWORD_ERRORS: Record<string, string> = {
  WRONG_PASSWORD: 'Your current password is not correct.',
  CURRENT_PASSWORD_REQUIRED: 'Enter your current password.',
}

function PasswordForm() {
  const { saveProfile } = useCurrentUser()
  const { showToast } = useToast()
  const [form, setForm] = useState(EMPTY_PASSWORDS)
  const [errors, setErrors] = useState<FormErrors<keyof PasswordChangeForm>>({})
  const [saving, setSaving] = useState(false)

  function update(field: keyof PasswordChangeForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    // Kept before the await: React clears event.currentTarget afterwards.
    const formElement = event.currentTarget as HTMLFormElement
    const found = validatePasswordChange(form)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(formElement)
      return
    }

    setSaving(true)
    try {
      await saveProfile({ currentPassword: form.currentPassword, newPassword: form.newPassword })
      setForm(EMPTY_PASSWORDS)
      showToast('Password changed.', 'success')
    } catch (err) {
      const message = err instanceof ApiRequestError && CURRENT_PASSWORD_ERRORS[err.code]
      if (message) {
        setErrors({ currentPassword: message })
        // Focus the field itself: after a server reply React may not have drawn
        // the error yet, so focusFirstInvalid could find nothing to focus.
        const field = formElement.elements.namedItem('currentPassword')
        if (field instanceof HTMLInputElement) field.focus()
      } else {
        showToast(
          err instanceof ApiRequestError ? err.message : 'Could not change your password.',
          'danger',
        )
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <Input
        label="Current password"
        name="currentPassword"
        type="password"
        value={form.currentPassword}
        error={errors.currentPassword}
        onChange={(event) => update('currentPassword', event.target.value)}
        autoComplete="current-password"
      />
      <Input
        label="New password"
        type="password"
        value={form.newPassword}
        error={errors.newPassword}
        onChange={(event) => update('newPassword', event.target.value)}
        autoComplete="new-password"
      />
      <Input
        label="Repeat new password"
        type="password"
        value={form.confirmPassword}
        error={errors.confirmPassword}
        onChange={(event) => update('confirmPassword', event.target.value)}
        autoComplete="new-password"
      />

      <ul className={styles.rules} aria-label="Password rules">
        {passwordChecks(form.newPassword).map((check) => (
          <li key={check.label} className={`${styles.rule} ${check.ok ? styles.ruleOk : ''}`}>
            <span className={styles.ruleMark} aria-hidden="true">
              {check.ok ? '✓' : ''}
            </span>
            {check.label}
            <span className="visually-hidden">{check.ok ? ' (done)' : ' (missing)'}</span>
          </li>
        ))}
      </ul>

      <div className={styles.buttons}>
        <Button type="submit" loading={saving}>
          Change password
        </Button>
      </div>
    </form>
  )
}

/** EP-11 / FR-UM-14: every role can edit their own name, department and password. */
export default function ProfilePage() {
  const { user } = useCurrentUser()
  // The route guard only shows this page to a signed-in user.
  if (!user) return null

  return (
    <div className={styles.page}>
      <PageHeader eyebrow={ROLE_LABELS[user.role]} title="Profile" />

      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="profile-details">
          <h2 id="profile-details" className={styles.cardTitle}>
            Your details
          </h2>
          <DetailsForm user={user} />
        </section>

        <section className={styles.card} aria-labelledby="profile-password">
          <h2 id="profile-password" className={styles.cardTitle}>
            Change password
          </h2>
          <PasswordForm />
        </section>
      </div>
    </div>
  )
}
