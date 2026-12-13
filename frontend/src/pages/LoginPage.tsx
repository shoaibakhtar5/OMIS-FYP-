import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { MOCK_FLAGS } from '../api/config'
import { ApiRequestError, NETWORK_ERROR_STATUS } from '../api/errors'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import { useCurrentUser } from '../hooks/useCurrentUser'
import {
  focusFirstInvalid,
  hasErrors,
  validateLogin,
  type FormErrors,
  type LoginForm,
} from '../lib/validation'
import { landingPath } from '../routes/landing'
import styles from './auth.module.css'

const SUSPENDED_MESSAGE =
  "Your organization's access to OMIS is suspended. Contact the OMIS administrator."

/** Turns a failed login into a message for the user. */
function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiRequestError) || error.status === NETWORK_ERROR_STATUS) {
    return 'We could not reach OMIS. Check your connection and try again.'
  }
  switch (error.code) {
    // The same message for a wrong address and a wrong password (FR-UM-03).
    case 'INVALID_CREDENTIALS':
      return 'Incorrect e-mail or password. Check both and try again.'
    // UC-02 2.b and 2.c: say for how much longer the account is locked.
    case 'ACCOUNT_LOCKED': {
      const until = error.details?.lockedUntil
      const minutes =
        typeof until === 'string'
          ? Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60_000))
          : 15
      return `This account is locked after too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
    }
    // docs/ISSUES.md #23: the Super Admin suspended the organization.
    case 'ORGANIZATION_SUSPENDED':
      return SUSPENDED_MESSAGE
    // UC-02 2.d
    case 'ACCOUNT_INACTIVE':
      return 'This account is not active. Contact your administrator.'
    default:
      return error.status === 429
        ? 'Too many attempts. Wait a minute, then try again.'
        : 'Something went wrong while logging in. Try again in a moment.'
  }
}

/** SC-01 Login. */
export default function LoginPage() {
  const { user, checking, endReason, signIn } = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from

  const [form, setForm] = useState<LoginForm>({ email: '', password: '' })
  const [errors, setErrors] = useState<FormErrors<keyof LoginForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Already signed in (e.g. restored session): go straight to the app.
  if (!checking && user && !submitting) {
    return <Navigate to={landingPath(user.role, from)} replace />
  }

  function update(field: keyof LoginForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    // Clear a field's error as soon as the user edits it.
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError('')
    const found = validateLogin(form)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }

    setSubmitting(true)
    try {
      const signedIn = await signIn(form.email.trim(), form.password)
      navigate(landingPath(signedIn.role, from), { replace: true })
    } catch (error) {
      setSubmitError(loginErrorMessage(error))
      setSubmitting(false)
    }
  }

  return (
    <div className={styles.split}>
      <aside className={styles.brandPanel}>
        <div className={styles.brandRow}>
          <Logo />
          OMIS
        </div>
        <div className={styles.pitch}>
          <h2>
            Every meeting leaves <span className={styles.gold}>something behind.</span>
          </h2>
          <p>Decisions, risks and tasks, with the person responsible and the moment it was said.</p>
          <div className={styles.quote} aria-hidden="true">
            <div className={styles.quoteMeta}>
              <span>00:12:40</span>
              <span>Hamza Raza</span>
            </div>
            <p className={styles.quoteText}>
              “I can draft the OpenAPI spec for the top-up endpoints by Friday.”
            </p>
            <div className={styles.quoteTask}>
              <span className={styles.taskPill}>Task</span>
              Draft OpenAPI spec · Hamza Raza · Fri 27 Nov
            </div>
          </div>
        </div>
      </aside>

      {/* The form side is always the light cream theme, as in the brand artwork. */}
      <main className={styles.formSide} data-theme="light">
        <div className={styles.formBox}>
          <h1>Log in</h1>
          <p className={styles.lead}>Use the account your administrator created.</p>

          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            {endReason === 'expired' && !submitError && (
              <Notice tone="warning">Your session expired. Log in again to continue.</Notice>
            )}
            {endReason === 'suspended' && !submitError && (
              <Notice tone="danger">{SUSPENDED_MESSAGE}</Notice>
            )}
            {submitError && <Notice tone="danger">{submitError}</Notice>}

            <Input
              label="E-mail address"
              type="email"
              autoComplete="username"
              value={form.email}
              error={errors.email}
              onChange={(event) => update('email', event.target.value)}
              autoFocus
            />
            <div>
              <Input
                label="Password"
                type="password"
                autoComplete="current-password"
                value={form.password}
                error={errors.password}
                onChange={(event) => update('password', event.target.value)}
                aria-describedby={errors.password ? undefined : 'password-hint'}
              />
              <div className={styles.passwordRow}>
                <span id="password-hint">{errors.password ? '' : 'At least 8 characters'}</span>
                <Link to="/forgot-password" className={styles.linkButton}>
                  Forgot password?
                </Link>
              </div>
            </div>

            <Button type="submit" className={styles.submit} loading={submitting}>
              Log in
            </Button>

            {MOCK_FLAGS.auth && (
              <Notice tone="info">
                Mock mode: use admin@, ceo@, pm@, employee@, hr@ or marketing@omis.test with any
                password of 8 or more characters.
              </Notice>
            )}
          </form>

          <div className={styles.separator} />
          <p className={styles.footer}>
            New organization? <Link to="/request-access">Request access</Link>
          </p>
        </div>
      </main>
    </div>
  )
}
