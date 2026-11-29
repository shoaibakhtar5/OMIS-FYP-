import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { getMeeting } from '../../api/meetings'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string, meetingId = 'm-9') {
  const user = await login(email, 'password1')
  renderApp(`/meetings/${meetingId}/upload`, user)
  await screen.findByRole('heading', { name: 'Upload a recording' })
}

function chooseFile(name: string, content = 'audio bytes') {
  const file = new File([content], name, { type: 'audio/mp4' })
  fireEvent.change(screen.getByLabelText('Recording file'), { target: { files: [file] } })
  return file
}

function consent() {
  fireEvent.click(
    screen.getByRole('checkbox', {
      name: 'All participants have been told that this meeting is recorded',
    }),
  )
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('UploadRecordingPage (SC-06)', () => {
  it('requires the consent checkbox before uploading (BR-05)', async () => {
    await openAs('pm@omis.test')
    await screen.findByText('Drag the recording here')
    chooseFile('supplier-visit.m4a')
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    expect(
      screen.getByText('Confirm that all participants were told about the recording.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect((await getMeeting('m-9')).recording).toBeNull()
  })

  it('asks for a file first', async () => {
    await openAs('pm@omis.test')
    await screen.findByText('Drag the recording here')
    consent()
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(screen.getByText('Choose a recording file.')).toBeInTheDocument()
  })

  it('refuses an unsupported file type', async () => {
    await openAs('pm@omis.test')
    await screen.findByText('Drag the recording here')
    chooseFile('minutes.pdf')
    expect(screen.getByText('Use an MP3, WAV, M4A, OGG or WebM file.')).toBeInTheDocument()
  })

  it('refuses a file larger than 500 MB', async () => {
    await openAs('pm@omis.test')
    await screen.findByText('Drag the recording here')
    const file = new File(['x'], 'long-call.wav')
    Object.defineProperty(file, 'size', { value: 600 * 1024 * 1024 })
    fireEvent.change(screen.getByLabelText('Recording file'), { target: { files: [file] } })
    expect(screen.getByText(/The limit is 500 MB/)).toBeInTheDocument()
  })

  it('accepts a dropped file', async () => {
    await openAs('pm@omis.test')
    await screen.findByText('Drag the recording here')
    const file = new File(['audio'], 'dropped.ogg')
    fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files: [file] } })
    expect(screen.getByText('dropped.ogg')).toBeInTheDocument()
  })

  it('uploads with consent and then shows the processing status', async () => {
    await openAs('pm@omis.test')
    await screen.findByText('Drag the recording here')
    consent()
    chooseFile('supplier-visit.m4a')
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    expect(await screen.findByText(/The recording is uploaded/)).toBeInTheDocument()
    const status = screen.getByRole('region', { name: 'Processing status' })
    expect(within(status).getByText('Diarizing')).toBeInTheDocument()
    expect(within(status).getByText('Uploaded recording')).toBeInTheDocument()

    const meeting = await getMeeting('m-9')
    expect(meeting.recording?.source).toBe('UPLOAD')
    expect(meeting.status).toBe('ENDED')
  })

  it('shows the processing status when the meeting already has a recording', async () => {
    await openAs('ceo@omis.test', 'm-2')
    expect(await screen.findByText('This meeting already has a recording.')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Map speakers' })).toBeInTheDocument()
  })

  it('does not offer an upload for a live meeting', async () => {
    await openAs('pm@omis.test', 'm-4')
    expect(await screen.findByText(/This meeting is live/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Recording file')).not.toBeInTheDocument()
  })

  it('only lets the organizer upload', async () => {
    await openAs('ceo@omis.test')
    expect(
      await screen.findByText('Only the organizer can upload a recording for this meeting.'),
    ).toBeInTheDocument()
  })
})
