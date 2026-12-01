import { useEffect, useRef } from 'react'
import { getRecordingStatus } from '../api/meetings'
import type { RecordingStatusResponse } from '../types'

/** How often a list asks for the status of recordings still in processing. */
export const STATUS_POLL_MS = 5000

/**
 * Asks EP-20 for the status of each recording in `recordingIds` every
 * `intervalMs`, and passes each answer to `onStatus`. Pass only recordings
 * that are still being processed; polling stops when the list is empty.
 */
export function useStatusPolling(
  recordingIds: string[],
  onStatus: (status: RecordingStatusResponse) => void,
  intervalMs = STATUS_POLL_MS,
) {
  // The latest callback, so a new function on each render does not restart the timer.
  const callback = useRef(onStatus)
  useEffect(() => {
    callback.current = onStatus
  })

  const key = recordingIds.join(',')
  useEffect(() => {
    if (!key) return
    const ids = key.split(',')
    const timer = setInterval(() => {
      for (const id of ids) {
        getRecordingStatus(id)
          .then((status) => callback.current(status))
          .catch(() => undefined) // a missed poll is retried on the next tick
      }
    }, intervalMs)
    return () => clearInterval(timer)
  }, [key, intervalMs])
}
