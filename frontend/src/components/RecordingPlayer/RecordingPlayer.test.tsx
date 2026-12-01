import { render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { callEndpoint } from '../../api/client'
import { ENDPOINTS } from '../../api/endpoints'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import RecordingPlayer, { type PlayerHandle } from './RecordingPlayer'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
  await login('pm@omis.test', 'password1')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('RecordingPlayer (SC-07)', () => {
  it('loads the playback link (EP-23) into an audio player', async () => {
    render(<RecordingPlayer recordingId="r-1" />)
    const player = screen.getByLabelText('Meeting recording')
    await waitFor(() => expect(player).toHaveAttribute('src'))
    expect(player).toHaveAttribute('controls')
  })

  it('plays from a given time when asked', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const ref = createRef<PlayerHandle>()
    render(<RecordingPlayer recordingId="r-1" ref={ref} />)
    const player = screen.getByLabelText<HTMLAudioElement>('Meeting recording')

    ref.current?.playFrom(42_000)
    expect(player.currentTime).toBe(42)
    expect(play).toHaveBeenCalledOnce()
  })

  it('explains when the recording file was deleted', async () => {
    await callEndpoint(ENDPOINTS.deleteRecordingFile, { params: { id: 'r-1' } })
    render(<RecordingPlayer recordingId="r-1" />)
    expect(await screen.findByText(/recording was deleted/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Meeting recording')).toBeNull()
  })
})
