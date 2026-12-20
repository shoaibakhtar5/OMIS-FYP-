import { useEffect, useRef } from 'react'
import { getRecordingStatus } from '../api/meetings'
import { MAX_POLL_MS, nextPollDelay } from '../lib/processing'
import type { RecordingStatusResponse } from '../types'

/** First wait between two polls of a list of recordings (CI-07). */
export const STATUS_POLL_MS = 5000

/**
 * Asks EP-20 for the status of each recording in `recordingIds` and passes
 * each answer to `onStatus`. The wait starts at `intervalMs` and grows while
 * no status changes (nextPollDelay). Pass only recordings that are still
 * being processed; polling stops when the list is empty.
 */
export function useStatusPolling(
  recordingIds: string[],
  onStatus: (status: RecordingStatusResponse) => void,
  intervalMs = STATUS_POLL_MS,
  maxIntervalMs = MAX_POLL_MS,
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
    const last = new Map<string, string>()
    let delay = intervalMs
    let timer: ReturnType<typeof setTimeout> | undefined
    let active = true

    async function poll() {
      const answers = await Promise.all(
        // A missed poll is retried on the next round.
        ids.map((id) => getRecordingStatus(id).catch(() => null)),
      )
      if (!active) return
      let changed = false
      for (const status of answers) {
        if (!status) continue
        if (last.get(status.recordingId) !== status.status) changed = true
        last.set(status.recordingId, status.status)
        callback.current(status)
      }
      delay = nextPollDelay(delay, changed, intervalMs, maxIntervalMs)
      timer = setTimeout(poll, delay)
    }

    timer = setTimeout(poll, delay)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key, intervalMs, maxIntervalMs])
}
