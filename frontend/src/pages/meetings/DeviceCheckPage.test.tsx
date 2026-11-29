import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { getMeeting } from '../../api/meetings'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

/** A pretend browser microphone and camera, since jsdom has none. */
function mockMedia(failWith?: string) {
  const track = { stop: vi.fn(), kind: 'audio' }
  const stream = { active: true, getTracks: () => [track] } as unknown as MediaStream
  const getUserMedia = vi.fn(() =>
    failWith ? Promise.reject(new DOMException('failed', failWith)) : Promise.resolve(stream),
  )
  const enumerateDevices = vi.fn(() =>
    Promise.resolve([
      { kind: 'audioinput', deviceId: 'mic-desk', label: 'Desk microphone' },
      { kind: 'videoinput', deviceId: 'cam-1', label: 'Webcam' },
    ] as MediaDeviceInfo[]),
  )
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, enumerateDevices },
  })
  return { track, getUserMedia }
}

async function openAs(email: string, meetingId: string) {
  const user = await login(email, 'password1')
  renderApp(`/meetings/${meetingId}/join`, user)
  await screen.findByRole('heading', { name: 'Check your devices' })
}

function acknowledge() {
  fireEvent.click(screen.getByRole('checkbox', { name: 'I have read the recording notice' }))
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  Reflect.deleteProperty(navigator, 'mediaDevices')
})

describe('DeviceCheckPage (SC-15)', () => {
  it('lets the host start the meeting after reading the recording notice', async () => {
    const { track } = mockMedia()
    await openAs('pm@omis.test', 'm-10')
    expect(await screen.findByRole('option', { name: 'Desk microphone' })).toBeInTheDocument()

    const start = screen.getByRole('button', { name: 'Start meeting' })
    expect(start).toBeDisabled()
    acknowledge()
    expect(start).toBeEnabled()
    fireEvent.click(start)

    expect(await screen.findByRole('heading', { name: 'Live meeting' })).toBeInTheDocument()
    expect((await getMeeting('m-10')).status).toBe('IN_PROGRESS')
    // Leaving the page turns the microphone off.
    expect(track.stop).toHaveBeenCalled()
  })

  it('lets an invited participant enter a live meeting and shows who is here', async () => {
    mockMedia()
    await openAs('employee@omis.test', 'm-4')
    expect(await screen.findByText(/people present · started/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start meeting' })).not.toBeInTheDocument()
    acknowledge()
    const enter = screen.getByRole('button', { name: 'Enter meeting' })
    await waitFor(() => expect(enter).toBeEnabled())
    fireEvent.click(enter)
    expect(await screen.findByRole('heading', { name: 'Live meeting' })).toBeInTheDocument()
  })

  it('explains a blocked microphone and still allows entering to listen', async () => {
    mockMedia('NotAllowedError')
    await openAs('employee@omis.test', 'm-4')
    expect(await screen.findByText(/Access to the microphone is blocked/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

    acknowledge()
    expect(screen.getByRole('button', { name: 'Enter meeting' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Enter without a microphone' }))
    expect(await screen.findByRole('heading', { name: 'Live meeting' })).toBeInTheDocument()
  })

  it('says when no microphone is connected', async () => {
    mockMedia('NotFoundError')
    await openAs('employee@omis.test', 'm-4')
    expect(
      await screen.findByText('No microphone was found. Connect one and try again.'),
    ).toBeInTheDocument()
  })

  it('shows a camera preview only when the user turns it on', async () => {
    const { getUserMedia } = mockMedia()
    await openAs('employee@omis.test', 'm-4')
    expect(screen.getByText('Camera is off')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Camera preview' }))
    expect(
      await screen.findByLabelText('Camera preview', { selector: 'video' }),
    ).toBeInTheDocument()
    expect(getUserMedia).toHaveBeenCalledWith({ video: true })
  })

  it('waits for the host when the meeting has not started', async () => {
    mockMedia()
    await openAs('employee@omis.test', 'm-10')
    expect(await screen.findByText(/host has not started this meeting yet/)).toBeInTheDocument()
    acknowledge()
    expect(screen.getByRole('button', { name: 'Enter meeting' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Enter without a microphone' })).toBeDisabled()
  })

  it('does not offer to join an ended meeting', async () => {
    mockMedia()
    await openAs('employee@omis.test', 'm-1')
    expect(await screen.findByText('This meeting has ended.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enter meeting' })).not.toBeInTheDocument()
  })

  it('refuses someone who is not invited', async () => {
    mockMedia()
    await openAs('ceo@omis.test', 'm-4')
    expect(await screen.findByText(/You are not invited to this meeting/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
