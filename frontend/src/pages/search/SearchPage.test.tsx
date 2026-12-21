import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { resultLink, searchDates } from '../../lib/search'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string, path = '/search') {
  const user = await login(email, 'password1')
  renderApp(path, user)
  await screen.findByRole('heading', { name: 'Search' })
}

function searchFor(text: string) {
  fireEvent.change(screen.getByLabelText('Search for'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('SearchPage (UC-21, Extended)', () => {
  it('needs at least two characters', async () => {
    await openAs('pm@omis.test')
    searchFor('a')
    expect(screen.getByText('Enter at least two characters.')).toBeInTheDocument()
  })

  it('finds meetings and tasks and marks the match', async () => {
    await openAs('pm@omis.test')
    searchFor('OTP')
    expect(await screen.findByText(/results for “OTP”/)).toBeInTheDocument()
    const task = screen.getAllByRole('listitem').find((li) => within(li).queryByText('Task'))!
    expect(within(task).getAllByText('OTP', { selector: 'mark' }).length).toBeGreaterThan(0)
    expect(within(task).getByRole('link', { name: 'PayLink sprint 14 planning' })).toHaveAttribute(
      'href',
      '/meetings/m-1?tab=tasks',
    )
  })

  it('filters by type', async () => {
    await openAs('pm@omis.test', '/search?q=OTP&type=TRANSCRIPT')
    await screen.findByText(/results? for “OTP”/)
    const badges = screen.getAllByText(/^(Meeting|Task|Decision|Risk|Transcript)$/, {
      selector: 'span',
    })
    expect(badges.every((b) => b.textContent === 'Transcript')).toBe(true)
  })

  it('filters by a date range in Pakistan time (SC-13)', async () => {
    await openAs('pm@omis.test', '/search?q=the')
    await screen.findByText(/results? for “the”/)
    // Each result shows its meeting date, e.g. "Tue 24 Nov · 10:00".
    const datesShown = () =>
      screen.getAllByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+ \w{3} · /).map((el) => el.textContent)
    expect(new Set(datesShown()).size).toBeGreaterThan(1)

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-24' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-24' } })
    await waitFor(() => expect(datesShown().every((d) => d!.startsWith('Tue 24 Nov'))).toBe(true))
  })

  it('filters by participant (SC-13, FR-OM-05)', async () => {
    await openAs('ceo@omis.test', '/search?q=the')
    await screen.findByText(/results? for “the”/)
    const count = () => screen.getAllByRole('link', { name: 'PayLink sprint 14 planning' }).length
    expect(count()).toBeGreaterThan(0)

    // Marketing was not in the sprint planning, so its results go away.
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('Participant')).getAllByRole('option').length,
      ).toBeGreaterThan(1),
    )
    fireEvent.change(screen.getByLabelText('Participant'), { target: { value: 'u-mkt' } })
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'PayLink sprint 14 planning' })).toBeNull(),
    )
    expect(await screen.findByText(/results? for “the”/)).toBeInTheDocument()
  })

  it('keeps the participant from the address', async () => {
    await openAs('ceo@omis.test', '/search?q=the&participant=u-mkt')
    await waitFor(() => expect(screen.getByLabelText('Participant')).toHaveValue('u-mkt'))
  })

  it('has no participant filter for an Employee, who may not list people (EP-10)', async () => {
    await openAs('employee@omis.test', '/search?q=Ramzan&participant=u-ceo')
    expect(await screen.findByText(/results? for “Ramzan”/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Participant')).toBeNull()
  })

  it('explains a From date after the To date', async () => {
    await openAs('pm@omis.test', '/search?q=OTP&from=2026-11-30&to=2026-11-01')
    expect(await screen.findByText(/The From date is after the To date/)).toBeInTheDocument()
  })

  it('only finds meetings the user may see', async () => {
    await openAs('employee@omis.test')
    searchFor('Ramzan')
    expect(await screen.findByText(/results? for “Ramzan”/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Client call: Zarai Bank onboarding' })).toBeNull()
    searchFor('Zarai Bank onboarding')
    expect(await screen.findByText('Nothing found for “Zarai Bank onboarding”.')).toBeVisible()
  })

  it('turns picked dates into a whole-day range in Pakistan time', () => {
    expect(searchDates('2026-11-24', '2026-11-24')).toEqual({
      from: '2026-11-23T19:00:00.000Z',
      to: '2026-11-24T19:00:00.000Z',
    })
    expect(searchDates('', '')).toEqual({})
  })

  it('sends a transcript result to the passage in the record', () => {
    expect(
      resultLink({
        type: 'TRANSCRIPT',
        id: 'm-1-s2',
        meetingId: 'm-1',
        meetingTitle: '',
        meetingDate: '',
        excerpt: '',
      }),
    ).toBe('/meetings/m-1?tab=transcript&segment=m-1-s2')
  })
})
