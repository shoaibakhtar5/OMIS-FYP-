import { useState } from 'react'
import Button from '../../components/Button/Button'
import Modal from '../../components/Modal/Modal'
import Notice from '../../components/Notice/Notice'
import type { PasswordLink, User } from '../../types'
import styles from './admin.module.css'

interface PasswordLinkDialogProps {
  user: User
  link: PasswordLink
  /** True right after the user was invited. */
  isNew: boolean
  onClose: () => void
}

const expiryFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Karachi',
})

/**
 * Shows a one-time password link (FR-UM-10). When e-mail is not configured
 * the Super Admin copies it and gives it to the user (UC-04 step 3).
 */
export default function PasswordLinkDialog({
  user,
  link,
  isNew,
  onClose,
}: PasswordLinkDialogProps) {
  const [copied, setCopied] = useState(false)
  // The server leaves the link out when it was e-mailed (agreed in openapi.yaml).
  const fullLink =
    link.link === null
      ? null
      : link.link.startsWith('http')
        ? link.link
        : `${window.location.origin}${link.link}`

  async function copy() {
    if (!fullLink) return
    try {
      await navigator.clipboard.writeText(fullLink)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Modal
      open
      title={isNew ? `${user.name} was invited` : `Password link for ${user.name}`}
      onClose={onClose}
      footer={
        <>
          {fullLink && (
            <Button variant="secondary" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className={styles.form}>
        {link.emailSent ? (
          <Notice tone="success">The link was sent to {user.email}.</Notice>
        ) : (
          <Notice tone="warning">
            E-mail is not set up, so the link was not sent. Copy it and give it to {user.name}.
          </Notice>
        )}
        {fullLink && (
          <input
            className={styles.linkBox}
            readOnly
            value={fullLink}
            aria-label="One-time password link"
            onFocus={(event) => event.target.select()}
          />
        )}
        <p className={styles.fieldHint}>
          It works once and expires at {expiryFormat.format(new Date(link.expiresAt))}.
        </p>
      </div>
    </Modal>
  )
}
