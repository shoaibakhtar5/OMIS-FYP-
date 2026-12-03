import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { ApiRequestError } from '../../api/errors'
import { getMeeting } from '../../api/meetings'
import * as handlers from '../../mocks/handlers'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

vi.mock('../../mocks/handlers', async (importOriginal) => {
  const original = await importOriginal<typeof handlers>()
  return { ...original, handleMockRequest: vi.fn(original.handleMockRequest) }
})

async function openAs(email: string) {
  const user = await login(email, 'password1')
  renderApp('/uploads/new', user)
  await screen.findByText('Drag the recording here')
}

/** The meeting held outside OMIS, on a past date. */
function describeMeeting(title = 'Supplier visit debrief', date = '2026-11-20', time = '10:00') {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: title } })
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } })
  fireEvent.change(screen.getByLabelText('Started at'), { target: { value: time } })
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

function upload() {
  fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
}

beforeEach(async () => {
  // "Today" is fixed, so the past and future dates below stay what they are.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T12:00:00+05:00'))
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(handlers.handleMockRequest).mockRestore()
})

describe('UploadRecordingPage (SC-06, UC-10)', () => {
  it('asks for the meeting details first', async () => {
    await openAs('pm@omis.test')
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: ' ' } })
    consent()
    chooseFile('supplier-visit.m4a')
    upload()

    expect(screen.getByText('Enter a title.')).toBeInTheDocument()
    expect(screen.getByText('Choose when it started.')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('refuses a meeting that has not taken place yet', async () => {
    await openAs('pm@omis.test')
    describeMeeting('Tomorrow', '2026-11-29', '23:00')
    consent()
    chooseFile('supplier-visit.m4a')
    upload()
    expect(screen.getByText(/This time is in the future/)).toBeInTheDocument()
  })

  it('requires the consent checkbox before uploading (BR-05)', async () => {
    await openAs('pm@omis.test')
    describeMeeting()
    chooseFile('supplier-visit.m4a')
    upload()

    expect(
      screen.getByText('Confirm that all participants were told about the recording.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('asks for a file', async () => {
    await openAs('pm@omis.test')
    describeMeeting()
    consent()
    upload()
    expect(screen.getByText('Choose a recording file.')).toBeInTheDocument()
  })

  it('refuses an unsupported file type', async () => {
    await openAs('pm@omis.test')
    chooseFile('minutes.pdf')
    expect(screen.getByText('Use an MP3, WAV, M4A, OGG or WebM file.')).toBeInTheDocument()
  })

  it('refuses a file larger than 500 MB', async () => {
    await openAs('pm@omis.test')
    const file = new File(['x'], 'long-call.wav')
    Object.defineProperty(file, 'size', { value: 600 * 1024 * 1024 })
    fireEvent.change(screen.getByLabelText('Recording file'), { target: { files: [file] } })
    expect(screen.getByText(/The limit is 500 MB/)).toBeInTheDocument()
  })

  it('accepts a dropped file', async () => {
    await openAs('pm@omis.test')
    const file = new File(['audio'], 'dropped.ogg')
    fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files: [file] } })
    expect(screen.getByText('dropped.ogg')).toBeInTheDocument()
  })

  it('uploads, creates the meeting record and shows the processing status', async () => {
    await openAs('pm@omis.test')
    describeMeeting()
    consent()
    chooseFile('supplier-visit.m4a')
    upload()

    expect(await screen.findByText(/The recording is uploaded/)).toBeInTheDocument()
    const status = screen.getByRole('region', { name: 'Processing status' })
    expect(within(status).getByText('Diarizing')).toBeInTheDocument()
    expect(within(status).getByText('Uploaded recording')).toBeInTheDocument()

    const link = screen.getByRole('link', { name: 'Open the meeting record' })
    const meetingId = link.getAttribute('href')!.split('/').pop()!
    const meeting = await getMeeting(meetingId)
    expect(meeting.title).toBe('Supplier visit debrief')
    expect(meeting.status).toBe('ENDED')
    expect(meeting.recording?.source).toBe('UPLOAD')
  })

  it('asks for another file when the server finds the recording too long', async () => {
    // The real server measures the length after the last part (EP-19) and
    // answers TOO_LONG; the mock cannot measure audio, so it is faked here.
    const actual = await vi.importActual<typeof handlers>('../../mocks/handlers')
    vi.mocked(handlers.handleMockRequest).mockImplementation((method, path, ...rest) =>
      path.endsWith('/complete')
        ? Promise.reject(
            new ApiRequestError(
              400,
              'TOO_LONG',
              'The recording is longer than three hours. Upload a shorter file.',
            ),
          )
        : actual.handleMockRequest(method, path, ...rest),
    )
    await openAs('pm@omis.test')
    describeMeeting()
    consent()
    chooseFile('all-day-workshop.m4a')
    upload()

    expect(
      await screen.findByText('The recording is longer than three hours. Upload a shorter file.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry upload' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled()
  })
})
