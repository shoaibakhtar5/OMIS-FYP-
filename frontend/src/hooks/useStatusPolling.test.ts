import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../api/auth'
import { endMeeting } from '../api/meetings'
import { mockSettings, resetMockData } from '../mocks/handlers'
import type { ProcessingStatus } from '../types'
import { useStatusPolling } from './useStatusPolling'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('useStatusPolling (SC-04)', () => {
  it('reports each new status of a recording in processing (EP-20)', async () => {
    await login('pm@omis.test', 'password1')
    const { recordingId } = await endMeeting('m-4')
    const seen: ProcessingStatus[] = []
    renderHook(() => useStatusPolling([recordingId], (s) => seen.push(s.status), 10))

    await waitFor(() => expect(seen).toContain('READY'))
    expect(seen).toContain('TRANSCRIBING')
    expect(seen).not.toContain('DIARIZING') // live path
  })

  it('does nothing without recordings to follow', async () => {
    const seen: string[] = []
    renderHook(() => useStatusPolling([], (s) => seen.push(s.status), 10))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(seen).toEqual([])
  })
})
