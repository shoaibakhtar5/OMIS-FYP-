import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { getMeeting } from '../../api/meetings'
import { isoToKarachi } from '../../lib/meetings'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string, path = '/meetings/new') {
  const user = await login(email, 'password1')
  renderApp(path, user)
  await screen.findByLabelText('Title')
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function addParticipant(name: string) {
  fill('Participants', name.slice(0, 3))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
}

/** Tomorrow in Pakistan time, so the date is always in the future. */
function tomorrow() {
  return isoToKarachi(new Date(Date.now() + 24 * 60 * 60_000).toISOString()).date
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('ScheduleMeetingPage (SC-05)', () => {
  it('lists the required fields before sending', async () => {
    await openAs('pm@omis.test')
    fireEvent.click(screen.getByRole('button', { name: 'Schedule meeting' }))
    expect(screen.getByText('Enter a title.')).toBeInTheDocument()
    expect(screen.getByText('Choose a date.')).toBeInTheDocument()
    expect(screen.getByText('Choose a start time.')).toBeInTheDocument()
    expect(screen.getByText('Add at least one participant besides yourself.')).toBeInTheDocument()
  })

  it('does not accept a date in the past', async () => {
    await openAs('pm@omis.test')
    fill('Title', 'Release checklist')
    fill('Date', '2026-01-05')
    fill('Start time', '11:00')
    addParticipant('Hamza Raza')
    fireEvent.click(screen.getByRole('button', { name: 'Schedule meeting' }))
    expect(screen.getByText(/already passed/)).toBeInTheDocument()
  })

  it('schedules a meeting and shows the join link', async () => {
    await openAs('pm@omis.test')
    fill('Title', 'Release checklist')
    fill('Date', tomorrow())
    fill('Start time', '11:00')
    fireEvent.click(screen.getByRole('radio', { name: 'Mixed' }))
    fill('Agenda (optional)', 'Go through the release checklist.')
    addParticipant('Hamza Raza')
    addParticipant('Usman Tariq')
    fireEvent.click(screen.getByRole('button', { name: 'Schedule meeting' }))

    const done = await screen.findByRole('region', { name: 'Meeting scheduled' })
    expect(within(done).getByText(/“Release checklist” is scheduled/)).toBeInTheDocument()
    const link = screen.getByLabelText('Join link') as HTMLInputElement
    expect(link.value).toMatch(/\/meetings\/m-\d+\/join$/)
  })

  it('shows the recording notice next to the form', async () => {
    await openAs('marketing@omis.test')
    expect(screen.getByText(/Each person is told that the meeting is recorded/)).toBeInTheDocument()
  })

  it('edits a scheduled meeting the user organizes', async () => {
    // The demo data's "today" is 29 November 2026, so m-5 (2 December) is still ahead.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-29T07:00:00Z'))
    onTestFinished(() => {
      vi.useRealTimers()
    })
    await openAs('pm@omis.test', '/meetings/m-5/edit')
    expect(screen.getByLabelText('Title')).toHaveValue('AgriSense dashboard design review')
    expect(screen.getByLabelText('Start time')).toHaveValue('14:00')
    fill('Title', 'AgriSense design review (v2)')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument()
    expect((await getMeeting('m-5')).title).toBe('AgriSense design review (v2)')
  })

  it('only lets title and agenda change once the meeting has started (FR-MM-02)', async () => {
    await openAs('pm@omis.test', '/meetings/m-1/edit')
    expect(screen.getByText(/already started, so only the title and agenda/)).toBeInTheDocument()
    expect(screen.getByLabelText('Date')).toBeDisabled()
    expect(screen.queryByLabelText('Participants')).not.toBeInTheDocument()
  })

  it('refuses to edit a meeting someone else organizes', async () => {
    const user = await login('ceo@omis.test', 'password1')
    renderApp('/meetings/m-5/edit', user)
    expect(
      await screen.findByText('Only the organizer of this meeting can edit it.'),
    ).toBeInTheDocument()
  })

  it('cancels the meeting from the edit page', async () => {
    await openAs('pm@omis.test', '/meetings/m-5/edit')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel meeting' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel meeting' }))
    expect(await screen.findByText(/was cancelled/)).toBeInTheDocument()
    expect((await getMeeting('m-5')).status).toBe('CANCELLED')
  })
})
