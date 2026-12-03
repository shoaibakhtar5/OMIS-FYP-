import { useEffect, useState } from 'react'
import { IDLE_LIMIT_MS, IDLE_WARNING_MS, idleMs, noteActivity } from '../api/activity'
import Button from '../components/Button/Button'
import Modal from '../components/Modal/Modal'

/** Seconds until the inactivity sign-out, or null while no warning is due. */
function secondsLeft(): number | null {
  const left = IDLE_LIMIT_MS - idleMs()
  return left <= IDLE_WARNING_MS ? Math.max(0, Math.ceil(left / 1000)) : null
}

/** 95 -> "1:35" */
function formatCountdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

interface IdleWarningProps {
  onLogout: () => void
}

/**
 * Warns two minutes before the 30-minute inactivity sign-out (NFR-SEC-14).
 * Any click or key press counts as activity and closes the warning. The
 * sign-out itself is done by the API client, so it also happens when this
 * tab is in the background.
 */
export default function IdleWarning({ onLogout }: IdleWarningProps) {
  const [left, setLeft] = useState<number | null>(null)

  useEffect(() => {
    const timer = setInterval(() => setLeft(secondsLeft()), 1000)
    return () => clearInterval(timer)
  }, [])

  function stay() {
    noteActivity()
    setLeft(null)
  }

  return (
    <Modal
      open={left !== null}
      title="Are you still there?"
      onClose={stay}
      footer={
        <>
          <Button variant="secondary" onClick={onLogout}>
            Log out
          </Button>
          <Button onClick={stay}>Stay signed in</Button>
        </>
      }
    >
      <p>
        For your security, OMIS signs you out after 30 minutes without activity. You will be signed
        out in <strong>{formatCountdown(left ?? 0)}</strong>.
      </p>
    </Modal>
  )
}
