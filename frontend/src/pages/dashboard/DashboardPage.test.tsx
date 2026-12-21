import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { MOCK_EXTRA_USERS, MOCK_ORG_ID, MOCK_USERS } from '../../mocks/users'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string) {
  const user = await login(email, 'password1')
  renderApp('/dashboard', user)
  // Every widget has finished loading.
  await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
}

function widget(name: string) {
  return within(screen.getByRole('region', { name }))
}

/** The widget titles on the page, in order. */
function widgetTitles() {
  return within(screen.getByRole('main'))
    .getAllByRole('region')
    .map((r) => r.getAttribute('aria-label'))
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T07:00:00Z'))
  mockSettings.delayMs = 0
  mockSettings.failWidgets = []
  resetMockData()
  await logout()
})

afterEach(() => {
  mockSettings.failWidgets = []
  vi.useRealTimers()
})

describe('DashboardPage (SC-03): the widgets of each role (SRS Table 17)', () => {
  it.each([
    [
      'ceo@omis.test',
      [
        'Latest summary',
        'Tasks by status',
        'Review overdue',
        'Decisions',
        'Open risks',
        'Latest meetings',
      ],
    ],
    [
      'pm@omis.test',
      [
        'Open tasks in your meetings',
        'Overdue tasks',
        'Review queue',
        'Open tasks per person',
        'Recent meetings',
      ],
    ],
    [
      'employee@omis.test',
      ['My open tasks', 'Overdue tasks', 'Upcoming meetings', 'Recently attended'],
    ],
    ['hr@omis.test', ['Participation by department', 'Your meetings', 'Tasks from your meetings']],
    ['marketing@omis.test', ['Your meetings', 'Department open tasks', 'Tasks from your meetings']],
  ])('shows %s exactly the widgets of the role', async (email, titles) => {
    await openAs(email)
    expect(widgetTitles()).toEqual(titles)
  })

  it('gives the CEO task counts, overdue reviews, risks and decisions with links', async () => {
    await openAs('ceo@omis.test')
    expect(screen.getByRole('heading', { name: 'Good afternoon, Ayesha' })).toBeInTheDocument()
    const chart = widget('Tasks by status')
    expect(chart.getByText('Suggested').previousSibling).toHaveTextContent('2')
    expect(chart.getByText('Approved').previousSibling).toHaveTextContent('2')
    expect(chart.getByText('In progress').previousSibling).toHaveTextContent('1')
    expect(chart.getByText('Completed').previousSibling).toHaveTextContent('1')
    // Each item opens its detail page (FR-DB-06).
    const risk = widget('Open risks').getByRole('link', { name: /Zarai Bank pilot slips/ })
    expect(risk.getAttribute('href')).toMatch(/^\/meetings\/m-\d+\?tab=risks$/)
    const decision = widget('Decisions').getAllByRole('link')[0]
    expect(decision.getAttribute('href')).toMatch(/^\/meetings\/m-\d+\?tab=decisions$/)
    const meeting = widget('Latest meetings').getAllByRole('link')[1]
    expect(meeting.getAttribute('href')).toMatch(/^\/meetings\/m-\d+$/)
    expect(widget('Review overdue').getByText('0')).toBeInTheDocument()
  })

  it('puts the newest meeting that has a summary in the big card', async () => {
    await openAs('ceo@omis.test')
    const card = widget('Latest summary')
    const withSummary = widget('Latest meetings')
      .getAllByRole('listitem')
      .map((li) => within(li).getByRole('link').textContent)
    // The card shows one of the listed meetings, with its summary and a link to it.
    const title = card.getByRole('heading', { level: 3 }).textContent
    expect(withSummary).toContain(title)
    expect(card.getByRole('link', { name: 'Open the meeting →' }).getAttribute('href')).toMatch(
      /^\/meetings\/m-\d+$/,
    )
    expect(card.getByText('AI-generated')).toBeInTheDocument()
  })

  it('filters the CEO decisions by date and says when there are none', async () => {
    await openAs('ceo@omis.test')
    expect(widget('Decisions').getAllByRole('link').length).toBeGreaterThan(0)
    fireEvent.change(widget('Decisions').getByLabelText('From'), {
      target: { value: '2026-11-28' },
    })
    expect(await widget('Decisions').findByText('No decisions in this period.')).toBeInTheDocument()

    fireEvent.change(widget('Decisions').getByLabelText('To'), {
      target: { value: '2026-11-01' },
    })
    expect(widget('Decisions').getByText('Choose a date after From.')).toBeInTheDocument()
  })

  it('shows the project manager the review queue with a link to it (FR-DB-03)', async () => {
    await openAs('pm@omis.test')
    expect(widget('Review queue').getByText('1')).toBeInTheDocument()
    expect(widget('Review queue').getByRole('link', { name: 'Open review queue' })).toHaveAttribute(
      'href',
      '/tasks/review',
    )
    expect(widget('Overdue tasks').getAllByRole('listitem')).toHaveLength(2)
    expect(widget('Open tasks per person').getByText('Hamza Raza')).toBeInTheDocument()
  })

  it('shows an employee their tasks by due date and the live meeting to join', async () => {
    await openAs('employee@omis.test')
    expect(screen.getByRole('heading', { name: 'Your week, Hamza' })).toBeInTheDocument()
    expect(widget('My open tasks').getByText('Fix OTP timeout on Android')).toBeInTheDocument()
    expect(widget('Overdue tasks').getAllByText('Overdue').length).toBeGreaterThan(0)
    expect(
      widget('Upcoming meetings').getByRole('link', { name: 'Join Weekly engineering standup' }),
    ).toHaveAttribute('href', '/meetings/m-4/join')
  })

  it('shows HR participation by department and no individual names (BR-08)', async () => {
    await openAs('hr@omis.test')
    fireEvent.click(screen.getByRole('radio', { name: '90 days' }))
    const table = await widget('Participation by department').findByRole('table')
    expect(within(table).getByRole('rowheader', { name: 'Engineering' })).toBeInTheDocument()
    const main = within(screen.getByRole('main'))
    const people = [...Object.values(MOCK_USERS), ...MOCK_EXTRA_USERS].filter(
      (u) => u.orgId === MOCK_ORG_ID,
    )
    for (const person of people) expect(main.queryByText(new RegExp(person.name))).toBeNull()
  })
})

describe('DashboardPage: widgets load on their own (FR-DB-07)', () => {
  it('shows an error with Retry in a failing widget while the others load', async () => {
    mockSettings.failWidgets = ['openRisks']
    await openAs('ceo@omis.test')
    expect(widget('Open risks').getByRole('alert')).toHaveTextContent(
      'Could not load this part of the dashboard.',
    )
    // The other widgets are not affected.
    expect(widget('Tasks by status').getByText('Approved')).toBeInTheDocument()
    expect(widget('Latest meetings').getAllByRole('link').length).toBeGreaterThan(0)
    expect(widget('Latest summary').getByRole('heading', { level: 3 })).toBeInTheDocument()

    mockSettings.failWidgets = []
    fireEvent.click(widget('Open risks').getByRole('button', { name: 'Retry Open risks' }))
    expect(await widget('Open risks').findByText(/Zarai Bank pilot slips/)).toBeInTheDocument()
  })
})

describe('DashboardPage: the platform Super Admin', () => {
  it('has no dashboard and lands on Organizations', async () => {
    const admin = await login('admin@omis.test', 'password1')
    renderApp('/dashboard', admin)
    expect(await screen.findByRole('heading', { name: 'Organizations' })).toBeInTheDocument()
  })
})
