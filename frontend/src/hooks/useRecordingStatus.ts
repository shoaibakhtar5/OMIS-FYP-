import { useCallback, useEffect, useState } from 'react'
import { isTemporary, userMessage } from '../api/errors'
import { getRecordingStatus } from '../api/meetings'
import { MAX_POLL_MS, nextPollDelay, stopsPolling } from '../lib/processing'
import type { RecordingStatusResponse } from '../types'
import { STATUS_POLL_MS } from './useStatusPolling'

/**
 * Follows one recording through processing by polling EP-20.
 * - The wait grows while the status stays the same (nextPollDelay).
 * - Polling stops at Ready, Failed, or when the organizer must map speakers.
 * - No connection or a server fault: shows a message and keeps trying.
 *   Any other error (not found, no access) stops polling with its message.
 * Call `restart` after the user retries a failed recording.
 */
export function useRecordingStatus(
  recordingId: string,
  initial?: RecordingStatusResponse,
  intervalMs = STATUS_POLL_MS,
  maxIntervalMs = MAX_POLL_MS,
) {
  const [status, setStatus] = useState<RecordingStatusResponse | null>(initial ?? null)
  const [error, setError] = useState('')
  // Bumped by restart() so polling starts again.
  const [round, setRound] = useState(0)

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = intervalMs
    let last = ''

    async function poll() {
      try {
        const next = await getRecordingStatus(recordingId)
        if (!active) return
        setStatus(next)
        setError('')
        if (stopsPolling(next.status)) return
        delay = nextPollDelay(delay, next.status !== last, intervalMs, maxIntervalMs)
        last = next.status
      } catch (err) {
        if (!active) return
        if (!isTemporary(err)) {
          setError(userMessage(err, 'Could not load the processing status.'))
          return
        }
        setError('Could not refresh the status. Trying again…')
        delay = nextPollDelay(delay, false, intervalMs, maxIntervalMs)
      }
      timer = setTimeout(poll, delay)
    }

    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [recordingId, intervalMs, maxIntervalMs, round])

  const restart = useCallback(() => setRound((r) => r + 1), [])
  return { status, setStatus, error, setError, restart }
}
