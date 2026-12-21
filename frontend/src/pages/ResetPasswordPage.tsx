import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { confirmPasswordReset } from '../api/auth'
import { ApiRequestError, isInvalidLink } from '../api/errors'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import { focusFirstInvalid, passwordChecks } from '../lib/validation'
import styles from './auth.module.css'

/**
 * Set a password from a one-time link (UC-03 step 3). The same page serves
 * reset links and the invitation links of new users (UC-04).
 */
export default function ResetPasswordPage() {
  const [params, setParams] = useSearchParams()
  // Kept in memory, then removed from the address bar so the one-time token
  // does not stay in the browser history or reach another site as a referrer.
  const [token] = useState(() => params.get('token') ?? '')
  useEffect(() => {
    if (params.has('token')) setParams({}, { replace: true })
  }, [params, setParams])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
  const [submitError, setSubmitError] = useState('')
  const [linkInvalid, setLinkInvalid] = useState(!token)
  const [done, setDone] = useState(false)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const failed = passwordChecks(password).find((check) => !check.ok)
    const found = {
      password: failed ? `The password needs: ${failed.label.toLowerCase()}.` : undefined,
      confirm: confirm !== password ? 'The two passwords do not match.' : undefined,
    }
    setErrors(found)
    if (found.password || found.confirm) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }

    setSaving(true)
    setSubmitError('')
    try {
      await confirmPasswordReset(token, password)
      setDone(true)
    } catch (error) {
      if (isInvalidLink(error)) {
        setLinkInvalid(true)
      } else {
        setSubmitError(
          error instanceof ApiRequestError
            ? error.message
            : 'Could not set the password. Try again.',
        )
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className={styles.centered}>
      <div className={styles.registerBox}>
        <div className={styles.brandRow}>
          <Logo />
          OMIS
        </div>
        <div className={styles.registerCard}>
          <h1>Set a new password</h1>
          {done ? (
            <>
              <Notice tone="success">Your password is set. You can log in now.</Notice>
              <p className={styles.centeredFooter}>
                <Link to="/login">Go to the login page</Link>
              </p>
            </>
          ) : linkInvalid ? (
            // UC-03 4.a: an expired or used link offers to send a new one.
            <>
              <Notice tone="danger">
                This link is no longer valid. Links work once and expire after 30 minutes.
              </Notice>
              <p className={styles.centeredFooter}>
                <Link to="/login" state={{ forgotPassword: true }}>
                  Send a new link
                </Link>
              </p>
            </>
          ) : (
            <form className={styles.form} onSubmit={handleSubmit} noValidate>
              <p className={styles.lead}>Choose a password you have not used here before.</p>
              {submitError && <Notice tone="danger">{submitError}</Notice>}
              <Input
                label="New password"
                type="password"
                autoComplete="new-password"
                value={password}
                error={errors.password}
                onChange={(event) => setPassword(event.target.value)}
                autoFocus
              />
              <Input
                label="Repeat the password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                error={errors.confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
              <ul className={styles.rules} aria-label="Password rules">
                {passwordChecks(password).map((check) => (
                  <li
                    key={check.label}
                    className={`${styles.rule} ${check.ok ? styles.ruleOk : ''}`}
                  >
                    <span className={styles.ruleMark} aria-hidden="true">
                      {check.ok ? '✓' : ''}
                    </span>
                    {check.label}
                    <span className="visually-hidden">{check.ok ? ' (done)' : ' (missing)'}</span>
                  </li>
                ))}
              </ul>
              <Button type="submit" className={styles.submit} loading={saving}>
                Set password
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
