import type { CreateUploadRequest, RecordingStatusResponse, UploadSession } from '../types'
import { ApiRequestError, isTemporary } from './errors'
import { completeUpload, createUpload, uploadChunk } from './meetings'

/** How far an upload got. Pass it back as `resume` to carry on after a failure. */
export interface UploadProgress {
  session: UploadSession
  /** Parts 0 to sentChunks - 1 are on the server. */
  sentChunks: number
}

export interface UploadOptions {
  /** The progress of an earlier try: the session is reused and sending starts after its last part. */
  resume?: UploadProgress
  /** Called after the session is created and after every part; feeds the progress bar. */
  onProgress?: (progress: UploadProgress) => void
  /** Return true to stop between parts, e.g. when the page is closed. */
  stopped?: () => boolean
  /** Tries per part before giving up. */
  attempts?: number
  /** Wait before the second try; doubled before each further try. */
  retryDelayMs?: number
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Sends one part, trying again after a short wait when the connection drops
 * or the server has a fault. Sending the same part twice is safe (EP-18).
 * Other errors (wrong part, no access) are thrown at once.
 */
async function sendChunk(
  recordingId: string,
  n: number,
  chunk: Blob,
  attempts: number,
  delayMs: number,
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await uploadChunk(recordingId, n, chunk)
    } catch (error) {
      if (attempt >= attempts || !isTemporary(error)) throw error
      await wait(delayMs * 2 ** (attempt - 1))
    }
  }
}

/**
 * Uploads a recording in parts (UC-10, EP-17 to EP-19):
 * 1. EP-17 creates the session; the server checks the consent flag here.
 * 2. EP-18 sends each part of `chunkSizeBytes`, with retries.
 * 3. EP-19 completes the upload. If the server says some parts are missing,
 *    they are sent again and the upload is completed once more.
 * Returns the recording status, or null when `stopped` ended it early.
 * Works the same against the mock backend and the real server.
 */
export async function uploadRecording(
  file: Blob,
  details: CreateUploadRequest,
  {
    resume,
    onProgress,
    stopped = () => false,
    attempts = 3,
    retryDelayMs = 1000,
  }: UploadOptions = {},
): Promise<RecordingStatusResponse | null> {
  const session = resume?.session ?? (await createUpload(details))
  let sentChunks = resume?.sentChunks ?? 0
  onProgress?.({ session, sentChunks })

  const partOf = (n: number) =>
    file.slice(n * session.chunkSizeBytes, (n + 1) * session.chunkSizeBytes)

  for (let n = sentChunks; n < session.totalChunks; n++) {
    if (stopped()) return null
    await sendChunk(session.recordingId, n, partOf(n), attempts, retryDelayMs)
    sentChunks = n + 1
    onProgress?.({ session, sentChunks })
  }
  if (stopped()) return null

  try {
    return await completeUpload(session.recordingId)
  } catch (error) {
    const missing = error instanceof ApiRequestError ? error.details?.missingChunks : undefined
    if (
      error instanceof ApiRequestError &&
      error.code === 'INCOMPLETE_UPLOAD' &&
      Array.isArray(missing)
    ) {
      for (const n of missing as number[]) {
        await sendChunk(session.recordingId, n, partOf(n), attempts, retryDelayMs)
      }
      return completeUpload(session.recordingId)
    }
    throw error
  }
}
