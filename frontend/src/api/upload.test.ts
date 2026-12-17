import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateUploadRequest, RecordingStatusResponse, UploadSession } from '../types'
import { ApiRequestError, NETWORK_ERROR_STATUS } from './errors'
import { completeUpload, createUpload, uploadChunk } from './meetings'
import { uploadRecording, type UploadProgress } from './upload'

vi.mock('./meetings', () => ({
  createUpload: vi.fn(),
  uploadChunk: vi.fn(),
  completeUpload: vi.fn(),
}))

const SESSION: UploadSession = {
  meetingId: 'm-9',
  recordingId: 'r-9',
  chunkSizeBytes: 4,
  totalChunks: 3,
}
const DONE = { recordingId: 'r-9', status: 'QUEUED' } as RecordingStatusResponse
const DETAILS = { title: 'Supplier visit', consentConfirmed: true } as CreateUploadRequest
// 10 bytes in parts of 4: "abcd", "efgh", "ij"
const FILE = new Blob(['abcdefghij'])
const NO_CONNECTION = new ApiRequestError(NETWORK_ERROR_STATUS, 'NETWORK_ERROR', '')

beforeEach(() => {
  vi.mocked(createUpload).mockReset().mockResolvedValue(SESSION)
  vi.mocked(uploadChunk).mockReset().mockResolvedValue(undefined)
  vi.mocked(completeUpload).mockReset().mockResolvedValue(DONE)
})

describe('uploadRecording', () => {
  it('creates the session with the consent flag, sends every part and completes', async () => {
    const progress: number[] = []
    const status = await uploadRecording(FILE, DETAILS, {
      onProgress: (p) => progress.push(p.sentChunks),
    })

    expect(createUpload).toHaveBeenCalledWith(DETAILS)
    expect(vi.mocked(createUpload).mock.calls[0][0].consentConfirmed).toBe(true)
    const parts = vi.mocked(uploadChunk).mock.calls
    expect(parts.map(([, n]) => n)).toEqual([0, 1, 2])
    expect(await parts[2][2].text()).toBe('ij')
    expect(progress).toEqual([0, 1, 2, 3])
    expect(status).toBe(DONE)
  })

  it('tries a part again when the connection drops', async () => {
    vi.mocked(uploadChunk).mockRejectedValueOnce(NO_CONNECTION)
    await uploadRecording(FILE, DETAILS, { retryDelayMs: 0 })
    expect(vi.mocked(uploadChunk).mock.calls.map(([, n]) => n)).toEqual([0, 0, 1, 2])
  })

  it('gives up after the last try and keeps the progress for a resume', async () => {
    vi.mocked(uploadChunk).mockResolvedValueOnce(undefined).mockRejectedValue(NO_CONNECTION)
    let last: UploadProgress | undefined
    await expect(
      uploadRecording(FILE, DETAILS, { retryDelayMs: 0, onProgress: (p) => (last = p) }),
    ).rejects.toBe(NO_CONNECTION)
    expect(uploadChunk).toHaveBeenCalledTimes(4) // part 0, then part 1 three times
    expect(last).toEqual({ session: SESSION, sentChunks: 1 })

    // Resume: no new session, sending starts at part 1.
    vi.mocked(uploadChunk).mockReset().mockResolvedValue(undefined)
    await uploadRecording(FILE, DETAILS, { resume: last })
    expect(createUpload).toHaveBeenCalledTimes(1)
    expect(vi.mocked(uploadChunk).mock.calls.map(([, n]) => n)).toEqual([1, 2])
  })

  it('does not retry an error that will not go away', async () => {
    const wrongPart = new ApiRequestError(400, 'INVALID_CHUNK', 'Wrong chunk number.')
    vi.mocked(uploadChunk).mockRejectedValue(wrongPart)
    await expect(uploadRecording(FILE, DETAILS, { retryDelayMs: 0 })).rejects.toBe(wrongPart)
    expect(uploadChunk).toHaveBeenCalledTimes(1)
  })

  it('sends the parts the server says are missing, then completes again', async () => {
    vi.mocked(completeUpload).mockRejectedValueOnce(
      new ApiRequestError(400, 'INCOMPLETE_UPLOAD', 'The upload is incomplete.', {
        missingChunks: [1],
      }),
    )
    expect(await uploadRecording(FILE, DETAILS)).toBe(DONE)
    expect(vi.mocked(uploadChunk).mock.calls.map(([, n]) => n)).toEqual([0, 1, 2, 1])
    expect(completeUpload).toHaveBeenCalledTimes(2)
  })

  it('stops between parts when asked', async () => {
    let parts = 0
    vi.mocked(uploadChunk).mockImplementation(async () => {
      parts++
    })
    const status = await uploadRecording(FILE, DETAILS, { stopped: () => parts >= 1 })
    expect(status).toBeNull()
    expect(parts).toBe(1)
    expect(completeUpload).not.toHaveBeenCalled()
  })
})
