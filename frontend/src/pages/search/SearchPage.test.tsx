import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { resultLink } from '../../lib/search'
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

  it('only finds meetings the user may see', async () => {
    await openAs('employee@omis.test')
    searchFor('Ramzan')
    expect(await screen.findByText(/results? for “Ramzan”/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Client call: Zarai Bank onboarding' })).toBeNull()
    searchFor('Zarai Bank onboarding')
    expect(await screen.findByText('Nothing found for “Zarai Bank onboarding”.')).toBeVisible()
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
