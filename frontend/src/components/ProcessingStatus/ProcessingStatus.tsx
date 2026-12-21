import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { userMessage } from '../../api/errors'
import { retryRecording } from '../../api/meetings'
import { useRecordingStatus } from '../../hooks/useRecordingStatus'
import { processingSteps, type StepState } from '../../lib/processing'
import { PROCESSING_STATUS_LABELS, type RecordingStatusResponse } from '../../types'
import Button from '../Button/Button'
import Notice from '../Notice/Notice'
import styles from './ProcessingStatus.module.css'

interface ProcessingStatusProps {
  recordingId: string
  /** The organizer can retry a failed recording and map speakers. */
  canManage: boolean
  /** Status already known, e.g. from the upload response. */
  initial?: RecordingStatusResponse
  /** First wait between two polls, in milliseconds; it grows while nothing changes. */
  intervalMs?: number
  /** Called once the recording is Ready, e.g. to load the new analysis. */
  onReady?: () => void
}

const STATE_TEXT: Record<StepState, string> = {
  done: 'done',
  current: 'in progress',
  pending: 'not started',
  failed: 'failed',
}

const STATUS_HINT: Partial<Record<RecordingStatusResponse['status'], string>> = {
  UPLOADED: 'The file is uploaded and waits for processing.',
  RECORDED: 'The meeting tracks are saved and wait for processing.',
  QUEUED: 'Waiting for the processing worker.',
  TRANSCRIBING: 'Turning speech into text. This can take a few minutes.',
  DIARIZING: 'Separating the voices in the recording.',
  ANALYZING: 'Writing the summary, decisions, risks and suggested tasks.',
}

/**
 * Shows where a recording is in processing. useRecordingStatus polls the
 * status endpoint until it is ready, failed, or waiting for speaker mapping
 * (FR-MM-11).
 */
export default function ProcessingStatus({
  recordingId,
  canManage,
  initial,
  intervalMs = 5000,
  onReady,
}: ProcessingStatusProps) {
  const { status, setStatus, error, setError, restart } = useRecordingStatus(
    recordingId,
    initial,
    intervalMs,
  )
  const [retrying, setRetrying] = useState(false)

  const ready = status?.status === 'READY'
  useEffect(() => {
    if (ready) onReady?.()
  }, [ready, onReady])

  async function retry() {
    setRetrying(true)
    try {
      setStatus(await retryRecording(recordingId))
      setError('')
      restart()
    } catch (err) {
      setError(userMessage(err, 'Could not retry. Try again.'))
    } finally {
      setRetrying(false)
    }
  }

  if (!status) {
    return (
      <section className={styles.card} aria-label="Processing status">
        {error ? (
          <Notice tone="danger">{error}</Notice>
        ) : (
          <p className={styles.muted} role="status">
            Loading the processing status…
          </p>
        )}
      </section>
    )
  }

  const steps = processingSteps(status.source, status.status, status.failedStage)
  const meetingPath = `/meetings/${status.meetingId}`
  const hint = STATUS_HINT[status.status]
  // Nothing was recorded in the live meeting: running it again cannot help.
  const canRetry = status.status === 'FAILED' && status.failedStage !== 'record'

  return (
    <section className={styles.card} aria-label="Processing status">
      <div className={styles.header}>
        <h2 className={styles.title}>Processing</h2>
        <span className={styles.muted}>
          {status.source === 'LIVE' ? 'Live meeting' : 'Uploaded recording'}
        </span>
      </div>

      <ol className={styles.steps}>
        {steps.map((step) => (
          <li
            key={step.status}
            className={`${styles.step} ${styles[step.state]}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            <span className={styles.marker} aria-hidden="true">
              {step.state === 'done' ? '✓' : step.state === 'failed' ? '×' : ''}
            </span>
            <span>
              {step.label}
              <span className="visually-hidden"> ({STATE_TEXT[step.state]})</span>
            </span>
          </li>
        ))}
      </ol>

      <div aria-live="polite" className={styles.message}>
        <p>
          Status: <strong>{PROCESSING_STATUS_LABELS[status.status]}</strong>
        </p>
        {hint && <p className={styles.muted}>{hint}</p>}

        {status.status === 'AWAITING_SPEAKER_MAPPING' &&
          (canManage ? (
            <p>
              The voices are separated. Match each voice to a participant to continue.{' '}
              <Link to={`${meetingPath}/speakers`}>Map speakers</Link>
            </p>
          ) : (
            <p className={styles.muted}>
              The organizer needs to match each voice to a participant before the analysis runs.
            </p>
          ))}

        {status.status === 'READY' && (
          <p>
            The transcript and summary are ready. <Link to={meetingPath}>Open the meeting</Link>
          </p>
        )}

        {status.status === 'FAILED' && (
          <Notice tone="danger">
            Processing stopped
            {status.failedStage ? ` at the ${status.failedStage} step` : ''}
            {status.errorMessage ? `: ${status.errorMessage.replace(/\.$/, '')}.` : '.'}
            {canRetry && !canManage && ' The organizer can run it again.'}
          </Notice>
        )}
      </div>

      {error && <Notice tone="warning">{error}</Notice>}

      {canRetry && canManage && (
        <div>
          <Button variant="secondary" loading={retrying} onClick={() => void retry()}>
            Retry processing
          </Button>
        </div>
      )}
    </section>
  )
}
