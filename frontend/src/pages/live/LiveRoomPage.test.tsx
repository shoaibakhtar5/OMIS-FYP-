import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import * as meetingsApi from '../../api/meetings'
import { roomSettings, setRoomProviderFactory } from '../../live'
import { MockRoomProvider } from '../../live/MockRoomProvider'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

let provider: MockRoomProvider
const defaultDelays = roomSettings.retryDelaysMs

async function openRoomAs(email: string, meetingId = 'm-4') {
  const user = await login(email, 'password1')
  renderApp(`/meetings/${meetingId}/live`, user)
}

/** Opens the room and goes through the recording notice. */
async function enterAs(email: string) {
  await openRoomAs(email)
  fireEvent.click(await screen.findByRole('checkbox', { name: 'I have read the recording notice' }))
  fireEvent.click(screen.getByRole('button', { name: 'Enter meeting' }))
  await screen.findByRole('list', { name: 'Participants' })
}

function people() {
  return within(screen.getByRole('list', { name: 'Participants' })).getAllByRole('listitem')
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  roomSettings.retryDelaysMs = [20, 20, 20]
  resetMockData()
  await logout()
  setRoomProviderFactory(({ invited }) => {
    provider = new MockRoomProvider({
      people: invited.slice(0, 3),
      joinDelayMs: 1,
      speakerEveryMs: 50,
    })
    return provider
  })
})

afterEach(() => {
  setRoomProviderFactory(null)
  roomSettings.retryDelaysMs = defaultDelays
})

describe('LiveRoomPage (SC-16)', () => {
  it('needs the recording notice acknowledged before entering', async () => {
    await openRoomAs('employee@omis.test')
    expect(await screen.findByText(/This meeting is recorded/)).toBeInTheDocument()
    const enter = screen.getByRole('button', { name: 'Enter meeting' })
    expect(enter).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Enter without a microphone' })).toBeDisabled()
    expect(screen.queryByRole('list', { name: 'Participants' })).toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: 'I have read the recording notice' }))
    expect(enter).toBeEnabled()
    fireEvent.click(enter)
    expect(await screen.findByRole('list', { name: 'Participants' })).toBeInTheDocument()
  })

  it('shows the people, mute state, recording indicator and active speaker', async () => {
    await enterAs('employee@omis.test')
    expect(people()).toHaveLength(3)
    expect(screen.getByRole('listitem', { name: 'Hamza Raza (you)' })).toBeInTheDocument()
    expect(screen.getByText(/^Recording ·/)).toBeInTheDocument()
    expect(await screen.findByRole('listitem', { name: /, speaking$/ })).toBeInTheDocument()
    expect(
      screen.getByText('Audio only is recorded, one track per person. Video is not recorded.'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Mute microphone' }))
    expect(screen.getByRole('button', { name: 'Mute microphone' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('turns your camera on in your own tile, without recording video (SC-16)', async () => {
    const track = { stop: vi.fn() }
    const stream = {
      getTracks: () => [track],
      getVideoTracks: () => [track],
    } as unknown as MediaStream
    vi.stubGlobal('MediaStream', class {})
    const getUserMedia = vi.fn(() => Promise.resolve(stream))
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices: () => Promise.resolve([]) },
    })
    try {
      await enterAs('employee@omis.test')
      const sendCamera = vi.spyOn(provider, 'sendCamera')
      const camera = screen.getByRole('button', { name: 'Camera' })
      expect(camera).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByLabelText('Your camera')).toBeNull()

      fireEvent.click(camera)
      expect(camera).toHaveAttribute('aria-pressed', 'true')
      expect(await screen.findByLabelText('Your camera')).toBeInTheDocument()
      expect(getUserMedia).toHaveBeenCalledWith({ video: true })
      await waitFor(() => expect(sendCamera).toHaveBeenLastCalledWith(track))
      expect(screen.getByText(/Video is not recorded/)).toBeInTheDocument()

      fireEvent.click(camera)
      expect(screen.queryByLabelText('Your camera')).toBeNull()
      await waitFor(() => expect(sendCamera).toHaveBeenLastCalledWith(null))
    } finally {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(navigator, 'mediaDevices')
    }
  })

  it('shows another person’s camera in their tile', async () => {
    vi.stubGlobal('MediaStream', class {})
    try {
      await enterAs('employee@omis.test')
      const other = provider.participants().find((p) => !p.isLocal)!
      act(() => provider.simulateCamera(other.id, {} as MediaStreamTrack))
      expect(screen.getByLabelText(`Camera of ${other.name}`)).toBeInTheDocument()

      act(() => provider.simulateCamera(other.id, null))
      expect(screen.queryByLabelText(`Camera of ${other.name}`)).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('explains when the camera cannot be used', async () => {
    await enterAs('employee@omis.test')
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }))
    expect(screen.getByText(/cannot use a camera/)).toBeInTheDocument()
  })

  it('shows End meeting only to the host', async () => {
    await enterAs('employee@omis.test')
    expect(screen.queryByRole('button', { name: 'End meeting for everyone' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument()
  })

  it('lets the host end the meeting after confirming, then shows processing', async () => {
    await enterAs('pm@omis.test')
    fireEvent.click(screen.getByRole('button', { name: 'End meeting for everyone' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/recording stops/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'End meeting' }))

    expect(await screen.findByRole('heading', { name: 'Processing started' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the meeting record' })).toHaveAttribute(
      'href',
      '/meetings/m-4',
    )
    expect((await meetingsApi.getMeeting('m-4')).status).toBe('ENDED')
    expect(provider.state).toBe('disconnected')
  })

  it('says so when nothing was recorded, without a retry that cannot work', async () => {
    vi.spyOn(meetingsApi, 'endMeeting').mockResolvedValue({
      recordingId: 'rec-x',
      meetingId: 'm-4',
      source: 'LIVE',
      status: 'FAILED',
      failedStage: 'record',
      errorMessage: 'No audio was recorded in this meeting.',
      updatedAt: new Date().toISOString(),
    })
    try {
      await enterAs('pm@omis.test')
      fireEvent.click(screen.getByRole('button', { name: 'End meeting for everyone' }))
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'End meeting' }),
      )

      expect(
        await screen.findByRole('heading', { name: 'The meeting has ended' }),
      ).toBeInTheDocument()
      expect(screen.getByText(/No audio was recorded in this meeting\.$/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Retry processing' })).toBeNull()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('waits for the server when the room closes before the answer to the host', async () => {
    vi.spyOn(meetingsApi, 'endMeeting').mockImplementation(async () => {
      provider.simulateRoomEnded()
      return new Promise(() => undefined)
    })
    try {
      await enterAs('pm@omis.test')
      fireEvent.click(screen.getByRole('button', { name: 'End meeting for everyone' }))
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'End meeting' }),
      )
      expect(await screen.findByText('Ending the meeting…')).toBeInTheDocument()
      expect(screen.queryByText(/The host ended the meeting/)).toBeNull()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('leaves and rejoins as the same person', async () => {
    await enterAs('employee@omis.test')
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('heading', { name: 'You left the meeting' })).toBeInTheDocument()
    expect(provider.participants().some((p) => p.isLocal)).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Rejoin' }))
    await screen.findByRole('list', { name: 'Participants' })
    expect(screen.getAllByText('Hamza Raza (you)')).toHaveLength(2) // tile and list
    expect(provider.participants().filter((p) => p.id === 'u-emp')).toHaveLength(1)
  })

  it('reconnects on its own after the connection drops', async () => {
    await enterAs('employee@omis.test')
    act(() => provider.simulateDisconnect(1))
    expect(screen.getByText(/Connection lost. Reconnecting/)).toBeInTheDocument()

    // The first retry fails, the second one gets back in.
    expect(await screen.findByText(/attempt 2 of 3/)).toBeInTheDocument()
    await screen.findByRole('list', { name: 'Participants' })
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)))
    expect(screen.queryByText(/Reconnecting/)).toBeNull()
    expect(provider.participants().filter((p) => p.id === 'u-emp')).toHaveLength(1)
  })

  it('gives up after the last retry and offers to try again', async () => {
    await enterAs('employee@omis.test')
    act(() => provider.simulateDisconnect(5))
    expect(await screen.findByRole('heading', { name: 'You are not connected' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('tells a participant when the host ended the meeting', async () => {
    await enterAs('employee@omis.test')
    act(() => provider.simulateRoomEnded())
    expect(await screen.findByText(/The host ended the meeting/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the meeting record' })).toBeInTheDocument()
  })

  it('refuses someone who is not invited', async () => {
    await openRoomAs('ceo@omis.test')
    expect(await screen.findByText(/You are not invited to this meeting/)).toBeInTheDocument()
  })
})
