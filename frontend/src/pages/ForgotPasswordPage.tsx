import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { requestPasswordReset } from '../api/auth'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import { isEmail } from '../lib/validation'
import styles from './auth.module.css'

/** SC-01 password reset, step 1 (UC-03): ask for a reset link by e-mail. */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!isEmail(email)) {
      setError('Enter a valid e-mail address, like name@company.com.')
      return
    }
    setSending(true)
    // The answer is the same whether or not the address is registered (FR-UM-06),
    // so even a failed request shows the neutral message.
    await requestPasswordReset(email.trim()).catch(() => undefined)
    setSending(false)
    setSent(true)
  }

  return (
    <main className={styles.centered}>
      <div className={styles.registerBox}>
        <div className={styles.brandRow}>
          <Logo />
          OMIS
        </div>
        <div className={styles.registerCard}>
          <h1>Reset your password</h1>
          <p className={styles.lead}>We will send a link to set a new password.</p>
          {sent ? (
            <Notice tone="success">
              If the address is registered, a reset link has been sent. It works once and expires in
              30 minutes. If no e-mail arrives, ask your Super Admin for a password link.
            </Notice>
          ) : (
            <form className={styles.form} onSubmit={handleSubmit} noValidate>
              <Input
                label="E-mail address"
                type="email"
                autoComplete="username"
                value={email}
                error={error}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setError('')
                }}
                autoFocus
              />
              <Button type="submit" className={styles.submit} loading={sending}>
                Send reset link
              </Button>
            </form>
          )}
        </div>
        <p className={styles.centeredFooter}>
          Remembered it? <Link to="/login">Log in</Link>
        </p>
      </div>
    </main>
  )
}
