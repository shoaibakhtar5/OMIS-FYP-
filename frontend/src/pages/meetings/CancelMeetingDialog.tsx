import { useState } from 'react'
import { ApiRequestError } from '../../api/errors'
import { cancelMeeting } from '../../api/meetings'
import Button from '../../components/Button/Button'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Modal from '../../components/Modal/Modal'
import Notice from '../../components/Notice/Notice'
import { cancelRule, formatMeetingDate } from '../../lib/meetings'
import type { Meeting } from '../../types'
import styles from './meetings.module.css'

interface CancelMeetingDialogProps {
  meeting: Meeting
  userId: string
  onClose: () => void
  onCancelled: (meeting: Meeting) => void
}

/**
 * UC-08: asks for confirmation before cancelling a scheduled meeting, or
 * explains why a live or ended meeting cannot be cancelled (alternative 1.a).
 */
export default function CancelMeetingDialog({
  meeting,
  userId,
  onClose,
  onCancelled,
}: CancelMeetingDialogProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rule = cancelRule(meeting, userId)

  if (!rule.allowed) {
    return (
      <Modal
        open
        title="This meeting cannot be cancelled"
        onClose={onClose}
        footer={<Button onClick={onClose}>OK</Button>}
      >
        <Notice tone="warning">{rule.reason}</Notice>
      </Modal>
    )
  }

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      onCancelled(await cancelMeeting(meeting.id))
    } catch (err) {
      // The server has the final word, e.g. if the host just started the meeting.
      setError(err instanceof ApiRequestError ? err.message : 'Could not cancel the meeting.')
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open
      title={`Cancel “${meeting.title}”?`}
      confirmLabel="Cancel meeting"
      cancelLabel="Keep meeting"
      danger
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <div className={styles.dialogText}>
        {error && <Notice tone="danger">{error}</Notice>}
        <p>
          The meeting on {formatMeetingDate(meeting.scheduledStart)} will be marked as cancelled.
          The {meeting.participants.length - 1} other participant
          {meeting.participants.length === 2 ? '' : 's'} will see this in their meeting list.
        </p>
      </div>
    </ConfirmDialog>
  )
}
