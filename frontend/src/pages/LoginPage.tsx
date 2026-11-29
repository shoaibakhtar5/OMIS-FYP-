import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { USE_MOCKS } from '../api/config'
import { ApiRequestError } from '../api/errors'
import Button from '../components/Button/Button'
import Checkbox from '../components/Checkbox/Checkbox'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { homePathForRole } from '../layouts/navigation'
import { hasErrors, validateLogin, type FormErrors, type LoginForm } from '../lib/validation'
import styles from './auth.module.css'

/** Turns a failed login into a message for the user. */
function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError && error.status === 401) {
    return 'Wrong e-mail address or password. Check both and try again.'
  }
  if (error instanceof ApiRequestError && error.status === 429) {
    return 'Too many attempts. Wait a minute, then try again.'
  }
  return 'We could not reach OMIS. Check your connection and try again.'
}

/** SC-01 Login. */
export default function LoginPage() {
  const { user, checking, sessionExpired, signIn } = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from

  const [form, setForm] = useState<LoginForm>({ email: '', password: '' })
  const [remember, setRemember] = useState(false)
  const [errors, setErrors] = useState<FormErrors<keyof LoginForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showReset, setShowReset] = useState(false)

  // Already signed in (e.g. restored session): go straight to the app.
  if (!checking && user && !submitting) {
    return <Navigate to={from ?? homePathForRole(user.role)} replace />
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
    if (hasErrors(found)) return

    setSubmitting(true)
    try {
      const signedIn = await signIn(form.email.trim(), form.password, remember)
      navigate(from ?? homePathForRole(signedIn.role), { replace: true })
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
          <h2>Every meeting leaves something behind.</h2>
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

      <main className={styles.formSide}>
        <div className={styles.formBox}>
          <h1>Log in</h1>
          <p className={styles.lead}>Use the account your administrator created.</p>

          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            {sessionExpired && !submitError && (
              <Notice tone="warning">Your session expired. Log in again to continue.</Notice>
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
              />
              <div className={styles.passwordRow}>
                <span>{errors.password ? '' : 'At least 8 characters'}</span>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => setShowReset((shown) => !shown)}
                >
                  Forgot password?
                </button>
              </div>
            </div>
            {showReset && (
              <Notice tone="info">
                Ask your Super Admin to send you a new invitation link. It lets you set a new
                password.
              </Notice>
            )}

            <Checkbox
              label="Keep me signed in on this device"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />

            <Button type="submit" className={styles.submit} loading={submitting}>
              Log in
            </Button>

            {USE_MOCKS && (
              <Notice tone="info">
                Mock mode: use admin@, ceo@, pm@, employee@, hr@ or marketing@omis.test with any
                password of 8 or more characters.
              </Notice>
            )}
          </form>

          <div className={styles.separator} />
          <p className={styles.footer}>
            Setting up for a new organization? <Link to="/register">Register an organization</Link>
          </p>
        </div>
      </main>
    </div>
  )
}
