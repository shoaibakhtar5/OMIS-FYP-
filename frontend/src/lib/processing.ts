import { PROCESSING_STATUS_LABELS, type ProcessingStatus, type RecordingSource } from '../types'

/*
  The two status paths (SRS Figure 3, FR-MM-11). A live meeting already has
  one track per person, so it skips Diarizing and Awaiting speaker mapping.
*/
const LIVE_PATH: ProcessingStatus[] = ['RECORDED', 'QUEUED', 'TRANSCRIBING', 'ANALYZING', 'READY']

const UPLOAD_PATH: ProcessingStatus[] = [
  'UPLOADED',
  'QUEUED',
  'TRANSCRIBING',
  'DIARIZING',
  'AWAITING_SPEAKER_MAPPING',
  'ANALYZING',
  'READY',
]

export function statusPath(source: RecordingSource): ProcessingStatus[] {
  return source === 'LIVE' ? LIVE_PATH : UPLOAD_PATH
}

/** Polling stops here: done, failed, or waiting for the organizer. */
export function stopsPolling(status: ProcessingStatus): boolean {
  return status === 'READY' || status === 'FAILED' || status === 'AWAITING_SPEAKER_MAPPING'
}

/** `failedStage` from the server names the worker step, e.g. "transcribe". */
const FAILED_STAGE_STATUS: Record<string, ProcessingStatus> = {
  upload: 'UPLOADED',
  record: 'RECORDED',
  queue: 'QUEUED',
  transcribe: 'TRANSCRIBING',
  diarize: 'DIARIZING',
  analyze: 'ANALYZING',
}

export type StepState = 'done' | 'current' | 'pending' | 'failed'

export interface Step {
  status: ProcessingStatus
  label: string
  state: StepState
}

/**
 * Each step of the path with its state. Steps before the current one are
 * done; READY counts as done. On FAILED the failed step is marked when the
 * server says which one it was.
 */
export function processingSteps(
  source: RecordingSource,
  status: ProcessingStatus,
  failedStage: string | null = null,
): Step[] {
  const path = statusPath(source)
  const failedAt = status === 'FAILED' ? (FAILED_STAGE_STATUS[failedStage ?? ''] ?? null) : null
  const current = status === 'FAILED' ? failedAt : status
  const index = current ? path.indexOf(current) : -1

  return path.map((step, i) => {
    let state: StepState = 'pending'
    if (step === failedAt) state = 'failed'
    else if (i < index || (step === 'READY' && status === 'READY')) state = 'done'
    else if (i === index && status !== 'FAILED') state = 'current'
    return { status: step, label: PROCESSING_STATUS_LABELS[step], state }
  })
}

/** Longest wait between two status polls (EP-20). */
export const MAX_POLL_MS = 30_000

/**
 * Back-off for status polling: while nothing changes the wait grows by half
 * each time, up to `maxMs`; a new status starts again from `baseMs`.
 * A recording that sits in Transcribing for ten minutes is then asked about
 * every 30 seconds instead of every 5.
 */
export function nextPollDelay(
  currentMs: number,
  changed: boolean,
  baseMs: number,
  maxMs = MAX_POLL_MS,
): number {
  if (changed) return baseMs
  return Math.min(Math.round(currentMs * 1.5), Math.max(maxMs, baseMs))
}
