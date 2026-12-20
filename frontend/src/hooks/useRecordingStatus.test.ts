import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, NETWORK_ERROR_STATUS } from '../api/errors'
import { getRecordingStatus } from '../api/meetings'
import type { ProcessingStatus, RecordingStatusResponse } from '../types'
import { useRecordingStatus } from './useRecordingStatus'

vi.mock('../api/meetings', () => ({ getRecordingStatus: vi.fn() }))

const answer = (status: ProcessingStatus) =>
  ({ recordingId: 'r-1', status }) as RecordingStatusResponse

beforeEach(() => {
  vi.mocked(getRecordingStatus).mockReset()
})

describe('useRecordingStatus (EP-20)', () => {
  it('polls until the recording is Ready, then stops', async () => {
    vi.mocked(getRecordingStatus)
      .mockResolvedValueOnce(answer('QUEUED'))
      .mockResolvedValueOnce(answer('TRANSCRIBING'))
      .mockResolvedValueOnce(answer('READY'))
    const { result } = renderHook(() => useRecordingStatus('r-1', undefined, 5, 20))

    await waitFor(() => expect(result.current.status?.status).toBe('READY'))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(getRecordingStatus).toHaveBeenCalledTimes(3)
  })

  it('stops at Failed', async () => {
    vi.mocked(getRecordingStatus).mockResolvedValue(answer('FAILED'))
    const { result } = renderHook(() => useRecordingStatus('r-1', undefined, 5, 20))
    await waitFor(() => expect(result.current.status?.status).toBe('FAILED'))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(getRecordingStatus).toHaveBeenCalledTimes(1)
  })

  it('keeps trying while the server cannot be reached', async () => {
    vi.mocked(getRecordingStatus)
      .mockRejectedValueOnce(new ApiRequestError(NETWORK_ERROR_STATUS, 'NETWORK_ERROR', ''))
      .mockResolvedValueOnce(answer('READY'))
    const { result } = renderHook(() => useRecordingStatus('r-1', undefined, 200, 400))
    await waitFor(() => expect(result.current.error).toMatch(/Trying again/))
    await waitFor(() => expect(result.current.status?.status).toBe('READY'))
    expect(result.current.error).toBe('')
  })

  it('stops with a message when the recording is not found', async () => {
    vi.mocked(getRecordingStatus).mockRejectedValue(
      new ApiRequestError(404, 'NOT_FOUND', 'Recording not found.'),
    )
    const { result } = renderHook(() => useRecordingStatus('r-1', undefined, 5, 20))
    await waitFor(() => expect(result.current.error).toBe('Recording not found.'))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(getRecordingStatus).toHaveBeenCalledTimes(1)
  })

  it('waits longer while the status stays the same', async () => {
    vi.useFakeTimers()
    vi.mocked(getRecordingStatus).mockResolvedValue(answer('TRANSCRIBING'))
    renderHook(() => useRecordingStatus('r-1', undefined, 100, 1000))
    await vi.advanceTimersByTimeAsync(0) // first poll at once
    await vi.advanceTimersByTimeAsync(100) // same status: next wait 150
    expect(getRecordingStatus).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(149)
    expect(getRecordingStatus).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(getRecordingStatus).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })
})
