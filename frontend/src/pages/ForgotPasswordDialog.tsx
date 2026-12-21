import { useState, type FormEvent } from 'react'
import { requestPasswordReset } from '../api/auth'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Modal from '../components/Modal/Modal'
import Notice from '../components/Notice/Notice'
import { isEmail } from '../lib/validation'
import styles from './auth.module.css'

interface ForgotPasswordDialogProps {
  open: boolean
  /** The address already typed on the login page, so the user need not type it twice. */
  initialEmail: string
  onClose: () => void
}

/**
 * SC-01 password reset, step 1 (UC-03): a popup on the login page that asks
 * for a reset link by e-mail. The link in the e-mail opens /reset-password.
 */
export default function ForgotPasswordDialog({
  open,
  initialEmail,
  onClose,
}: ForgotPasswordDialogProps) {
  return (
    <Modal open={open} title="Reset your password" onClose={onClose} className={styles.scenePopup}>
      {/* Mounted only while open, so each opening starts with a fresh form. */}
      {open && <ForgotPasswordForm initialEmail={initialEmail} onClose={onClose} />}
    </Modal>
  )
}

function ForgotPasswordForm({ initialEmail, onClose }: Omit<ForgotPasswordDialogProps, 'open'>) {
  const [email, setEmail] = useState(initialEmail)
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

  if (sent) {
    return (
      <div className={`${styles.form} ${styles.sceneFields}`}>
        <Notice tone="success">
          If the address is registered, a reset link has been sent. It works once and expires in 30
          minutes. If no e-mail arrives, ask your Super Admin for a password link.
        </Notice>
        <button
          type="button"
          className={`${styles.sceneLink} ${styles.popupBack}`}
          onClick={onClose}
        >
          Back to log in
        </button>
      </div>
    )
  }

  return (
    <form className={`${styles.form} ${styles.sceneFields}`} onSubmit={handleSubmit} noValidate>
      <p className={styles.dialogLead}>
        Enter the e-mail address of your account. We will send a link to set a new password.
      </p>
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
      <Button type="submit" variant="accent" className={styles.popupSubmit} loading={sending}>
        Send reset link
      </Button>
    </form>
  )
}
