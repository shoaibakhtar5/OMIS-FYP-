import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { endMeeting } from '../../api/meetings'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import ProcessingStatus from './ProcessingStatus'

async function showAs(email: string, recordingId: string, canManage = true) {
  await login(email, 'password1')
  render(
    <MemoryRouter>
      <ProcessingStatus recordingId={recordingId} canManage={canManage} intervalMs={5} />
    </MemoryRouter>,
  )
  return screen.findByRole('region', { name: 'Processing status' })
}

function stepNames() {
  return within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.replace(/\s*\(.*\)$/, ''))
}

/** The text of one step, including its state, e.g. "Diarizing (done)". */
function stepText(label: string) {
  const item = within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(label))
  return item?.textContent?.replace(/^\W+/, '')
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('ProcessingStatus', () => {
  it('shows the live path without Diarizing and speaker mapping', async () => {
    await showAs('pm@omis.test', 'r-1')
    await screen.findByText(/transcript and summary are ready/)
    expect(stepNames()).toEqual(['✓Recorded', '✓Queued', '✓Transcribing', '✓Analyzing', '✓Ready'])
    expect(screen.queryByText('Diarizing')).not.toBeInTheDocument()
  })

  it('follows a live recording from Recorded to Ready without diarization', async () => {
    await login('pm@omis.test', 'password1')
    const { recordingId } = await endMeeting('m-4')
    await showAs('pm@omis.test', recordingId)

    const seen = new Set<string>()
    await waitFor(
      () => {
        const current = within(screen.getByRole('list'))
          .getAllByRole('listitem')
          .map((li) => li.textContent ?? '')
        current.forEach((text) => seen.add(text))
        expect(screen.getByText(/transcript and summary are ready/)).toBeInTheDocument()
      },
      { timeout: 3000 },
    )
    expect(stepNames()).toEqual(['✓Recorded', '✓Queued', '✓Transcribing', '✓Analyzing', '✓Ready'])
    expect([...seen].some((text) => /Diariz|speaker mapping/i.test(text))).toBe(false)
  })

  it('shows the upload path and sends the organizer to speaker mapping', async () => {
    await showAs('ceo@omis.test', 'r-2')
    expect(await screen.findByRole('link', { name: 'Map speakers' })).toHaveAttribute(
      'href',
      '/meetings/m-2/speakers',
    )
    expect(stepNames()).toEqual([
      '✓Uploaded',
      '✓Queued',
      '✓Transcribing',
      '✓Diarizing',
      'Awaiting speaker mapping',
      'Analyzing',
      'Ready',
    ])
    expect(stepText('Awaiting speaker mapping')).toBe('Awaiting speaker mapping (in progress)')
  })

  it('tells a participant that the organizer maps the speakers', async () => {
    await showAs('marketing@omis.test', 'r-2', false)
    expect(await screen.findByText(/organizer needs to match each voice/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Map speakers' })).not.toBeInTheDocument()
  })

  it('shows a failure, retries it and polls until speaker mapping', async () => {
    await showAs('ceo@omis.test', 'r-8')
    expect(await screen.findByText(/Processing stopped at the transcribe step/)).toBeInTheDocument()
    expect(stepText('Transcribing')).toBe('Transcribing (failed)')

    fireEvent.click(screen.getByRole('button', { name: 'Retry processing' }))
    // The mock moves one step per poll: Queued, Transcribing, Diarizing, then it waits.
    expect(
      await screen.findByRole('link', { name: 'Map speakers' }, { timeout: 2000 }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry processing' })).not.toBeInTheDocument()
  })

  it('does not offer a retry to someone who is not the organizer', async () => {
    await showAs('pm@omis.test', 'r-8', false)
    expect(await screen.findByText(/The organizer can run it again/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry processing' })).not.toBeInTheDocument()
  })

  it('says when the recording cannot be found', async () => {
    await showAs('pm@omis.test', 'r-404')
    expect(await screen.findByText('This recording does not exist.')).toBeInTheDocument()
  })
})
