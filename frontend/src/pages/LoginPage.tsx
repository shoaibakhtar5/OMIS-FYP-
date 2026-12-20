import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { MOCK_FLAGS } from '../api/config'
import { ApiRequestError, NETWORK_ERROR_STATUS } from '../api/errors'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import { LanguageIcon, MicIcon, ReviewIcon } from '../components/SunsetScene/SceneIcons'
import SunsetScene from '../components/SunsetScene/SunsetScene'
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
import ForgotPasswordDialog from './ForgotPasswordDialog'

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
  const state = location.state as { from?: string; forgotPassword?: boolean } | null
  const from = state?.from

  const [form, setForm] = useState<LoginForm>({ email: '', password: '' })
  const [errors, setErrors] = useState<FormErrors<keyof LoginForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // The old /forgot-password address and "Send a new link" open the popup straight away.
  const [forgotOpen, setForgotOpen] = useState(state?.forgotPassword === true)

  // Already signed in (e.g. restored session): go straight to the app.
  if (!checking && user && !submitting) {
    return <Navigate to={landingPath(user.role, from)} replace />
  }

  function update(field: keyof LoginForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    // Clear a field's error as soon as the user edits it.
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  function closeForgot() {
    setForgotOpen(false)
    // Forget the "open the popup" note, so a reload of the page does not open it again.
    if (state?.forgotPassword) navigate('/login', { replace: true, state: from ? { from } : null })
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
    <div className={styles.scenePage}>
      <SunsetScene />
      <div className={styles.sceneInner}>
        <div className={styles.brandRow}>
          <Logo />
          OMIS
        </div>

        <div className={styles.sceneBody}>
          <section className={styles.sceneIntro}>
            <h2>
              {/* The space keeps "Welcome back" two words for screen readers. */}
              Welcome <br />
              back
            </h2>
            <p>
              Your meetings, turned into decisions, risks and tasks your team can track. Pick up
              where your last meeting left off.
            </p>
            <ul className={styles.scenePoints}>
              <li>
                <MicIcon />
                Live or uploaded
              </li>
              <li>
                <LanguageIcon />
                English · اردو · Mixed
              </li>
              <li>
                <ReviewIcon />
                Reviewed by a person
              </li>
            </ul>
          </section>

          <main className={styles.sceneForm}>
            <h1>Log in</h1>

            <form className={styles.sceneFields} onSubmit={handleSubmit} noValidate>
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
                placeholder="name@company.com"
                value={form.email}
                error={errors.email}
                onChange={(event) => update('email', event.target.value)}
                autoFocus
              />
              <Input
                label="Password"
                type="password"
                autoComplete="current-password"
                value={form.password}
                error={errors.password}
                hint="At least 8 characters"
                onChange={(event) => update('password', event.target.value)}
              />

              <div className={styles.sceneActions}>
                <Button
                  type="submit"
                  variant="accent"
                  className={styles.sceneSubmit}
                  loading={submitting}
                >
                  Log in
                </Button>
                <button
                  type="button"
                  className={styles.sceneLink}
                  onClick={() => setForgotOpen(true)}
                >
                  Forgot password?
                </button>
              </div>

              {MOCK_FLAGS.auth && (
                <Notice tone="info">
                  Mock mode: use admin@, ceo@, pm@, employee@, hr@ or marketing@omis.test with any
                  password of 8 or more characters.
                </Notice>
              )}
            </form>

            <p className={styles.sceneFooter}>
              New organization?{' '}
              <Link to="/request-access" className={styles.sceneLink}>
                Request access
              </Link>
            </p>
          </main>
        </div>
      </div>
      <ForgotPasswordDialog open={forgotOpen} initialEmail={form.email} onClose={closeForgot} />
    </div>
  )
}
