import { useState } from 'react'
import { userMessage } from '../../api/errors'
import { rerunAnalysis } from '../../api/meetings'
import Button from '../../components/Button/Button'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Notice from '../../components/Notice/Notice'
import type { RecordingStatusResponse } from '../../types'

interface RerunAnalysisProps {
  meetingId: string
  /** Called with the new processing status once the server has queued the run. */
  onStarted: (status: RecordingStatusResponse) => void
}

/** EP-26, FR-MA-09: the organizer runs the analysis of a Ready meeting again. */
export default function RerunAnalysis({ meetingId, onStarted }: RerunAnalysisProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function close() {
    setOpen(false)
    setError('')
  }

  async function rerun() {
    setBusy(true)
    setError('')
    try {
      const status = await rerunAnalysis(meetingId)
      setOpen(false)
      onStarted(status)
    } catch (err) {
      setError(userMessage(err, 'Could not start the analysis. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Run analysis again
      </Button>
      <ConfirmDialog
        open={open}
        title="Run the analysis again?"
        confirmLabel="Run again"
        busy={busy}
        onCancel={close}
        onConfirm={() => void rerun()}
      >
        <p>
          The summary, decisions and risks are written again from the transcript. The transcript
          itself does not change.
        </p>
        <p>
          Suggested tasks that nobody has reviewed yet are replaced. Approved and rejected tasks,
          and suggestions someone has edited, are kept.
        </p>
        {error && <Notice tone="danger">{error}</Notice>}
      </ConfirmDialog>
    </>
  )
}
