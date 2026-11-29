import { useState } from 'react'
import Button from '../../components/Button/Button'
import type { Meeting } from '../../types'
import styles from './meetings.module.css'

interface JoinLinkCardProps {
  /** The meeting once it exists; before saving the card explains what will happen. */
  meeting: Pick<Meeting, 'joinLink'> | null
}

/** "Meeting room" card of SC-05: the join link created when the meeting is scheduled. */
export default function JoinLinkCard({ meeting }: JoinLinkCardProps) {
  const [copied, setCopied] = useState(false)
  const link = meeting ? `${window.location.origin}${meeting.joinLink}` : null

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className={styles.card} aria-label="Meeting room">
      <h2 className={styles.cardTitle}>Meeting room</h2>
      <p className={styles.muted}>
        A room and a join link are created when you schedule. Participants can join once you start
        the meeting.
      </p>
      {link ? (
        <div className={styles.linkRow}>
          <input
            className={styles.linkBox}
            readOnly
            value={link}
            aria-label="Join link"
            onFocus={(event) => event.target.select()}
          />
          <Button variant="secondary" size="sm" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      ) : (
        <p className={styles.placeholderLink}>The join link appears here after saving.</p>
      )}
    </section>
  )
}
