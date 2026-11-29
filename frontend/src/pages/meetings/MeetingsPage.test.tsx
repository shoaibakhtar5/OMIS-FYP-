import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { getMeeting } from '../../api/meetings'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string) {
  const user = await login(email, 'password1')
  renderApp('/meetings', user)
  await screen.findByRole('table')
}

function rowOf(title: string) {
  return screen.getByRole('link', { name: title }).closest('tr') as HTMLElement
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('MeetingsPage', () => {
  it('shows the meeting status and the processing status in two columns', async () => {
    await openAs('ceo@omis.test')
    const upload = within(rowOf('Client call: Zarai Bank onboarding'))
    expect(upload.getByText('Ended')).toBeInTheDocument()
    expect(upload.getByText('Awaiting speaker mapping')).toBeInTheDocument()
    expect(upload.getByText('Upload')).toBeInTheDocument()

    const live = within(rowOf('Weekly engineering standup'))
    expect(live.getByText('In progress')).toBeInTheDocument()
    expect(live.getByText('Recording')).toBeInTheDocument()

    expect(within(rowOf('Office move planning')).getByText('Cancelled')).toBeInTheDocument()
    expect(within(rowOf('Q4 budget review')).getByText('Failed')).toBeInTheDocument()
  })

  it('lists the organizer and participants', async () => {
    await openAs('pm@omis.test')
    const row = within(rowOf('PayLink sprint 14 planning'))
    expect(row.getByText('Bilal Ahmed', { selector: 'td' })).toBeInTheDocument()
    expect(row.getByText('Bilal Ahmed, Hamza Raza, Ayesha Khan')).toBeInTheDocument()
  })

  it('filters by title, status and month', async () => {
    await openAs('ceo@omis.test')
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'ramzan' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'CANCELLED' } })
    expect(screen.getByRole('link', { name: 'Office move planning' })).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(2)

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-12' } })
    expect(
      screen.getByRole('link', { name: 'AgriSense dashboard design review' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'PayLink sprint 14 planning' }),
    ).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2025-01' } })
    expect(screen.getByText('No meetings match these filters.')).toBeInTheDocument()
  })

  it('shows a month calendar with each meeting on its day', async () => {
    await openAs('ceo@omis.test')
    fireEvent.click(screen.getByRole('radio', { name: 'Calendar' }))
    // Move the calendar to November 2026, the month of the demo data.
    const title = screen.getByRole('heading', { level: 2 })
    while (title.textContent !== 'November 2026') {
      const target = new Date('2026-11-15')
      const shown = new Date(`1 ${title.textContent}`)
      fireEvent.click(
        screen.getByRole('button', { name: shown < target ? 'Next month' : 'Previous month' }),
      )
    }
    const day24 = screen.getByRole('gridcell', { name: /^24/ })
    expect(
      within(day24).getByRole('link', { name: /PayLink sprint 14 planning/ }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument()
  })

  it('shows host actions only to the organizer', async () => {
    await openAs('pm@omis.test')
    const checkIn = within(rowOf('Daily check-in'))
    expect(checkIn.getByRole('link', { name: 'Start Daily check-in' })).toBeInTheDocument()
    expect(checkIn.getByRole('link', { name: 'Edit Daily check-in' })).toBeInTheDocument()
    expect(
      within(rowOf('Supplier visit debrief')).getByRole('link', {
        name: 'Upload a recording for Supplier visit debrief',
      }),
    ).toBeInTheDocument()
  })

  it('lets an invited employee join a live meeting but not host', async () => {
    await openAs('employee@omis.test')
    expect(
      within(rowOf('Weekly engineering standup')).getByRole('link', { name: 'Join' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Start / })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Upload a recording/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '+ Schedule meeting' })).not.toBeInTheDocument()
  })

  it('cancels a scheduled meeting after confirming', async () => {
    await openAs('pm@omis.test')
    const title = 'AgriSense dashboard design review'
    fireEvent.click(within(rowOf(title)).getByRole('button', { name: `Cancel ${title}` }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel meeting' }))
    expect(await screen.findByText(`“${title}” was cancelled.`)).toBeInTheDocument()
    expect(within(rowOf(title)).getByText('Cancelled')).toBeInTheDocument()
    expect((await getMeeting('m-5')).status).toBe('CANCELLED')
  })

  it('explains why a live meeting cannot be cancelled', async () => {
    await openAs('pm@omis.test')
    const title = 'Weekly engineering standup'
    fireEvent.click(within(rowOf(title)).getByRole('button', { name: `Cancel ${title}` }))
    const dialog = screen.getByRole('dialog', { name: 'This meeting cannot be cancelled' })
    expect(
      within(dialog).getByText(/This meeting is live\. End it from the meeting room/),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Cancel meeting' })).not.toBeInTheDocument()
    expect((await getMeeting('m-4')).status).toBe('IN_PROGRESS')
  })

  it('explains why an ended meeting cannot be cancelled', async () => {
    await openAs('pm@omis.test')
    const title = 'PayLink sprint 14 planning'
    fireEvent.click(within(rowOf(title)).getByRole('button', { name: `Cancel ${title}` }))
    expect(within(screen.getByRole('dialog')).getByText(/already taken place/)).toBeInTheDocument()
  })

  it('does not offer Cancel to someone who is not the organizer', async () => {
    await openAs('employee@omis.test')
    expect(screen.queryByRole('button', { name: /^Cancel / })).not.toBeInTheDocument()
  })
})
