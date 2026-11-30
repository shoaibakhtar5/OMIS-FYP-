import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string) {
  const user = await login(email, 'password1')
  renderApp('/dashboard', user)
  await screen.findAllByRole('region')
}

function panel(name: string) {
  return within(screen.getByRole('region', { name }))
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T07:00:00Z'))
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DashboardPage (SC-03)', () => {
  it('gives the CEO the whole organization with task status counts', async () => {
    await openAs('ceo@omis.test')
    expect(screen.getByRole('heading', { name: 'Good afternoon, Ayesha' })).toBeInTheDocument()
    const chart = panel('Tasks by status')
    expect(chart.getByText('Suggested').nextSibling).toHaveTextContent('2')
    expect(chart.getByText('Approved').nextSibling).toHaveTextContent('2')
    expect(chart.getByText('In progress').nextSibling).toHaveTextContent('1')
    expect(chart.getByText('Completed').nextSibling).toHaveTextContent('1')
    expect(panel('Open risks').getByText(/Zarai Bank pilot slips/)).toBeInTheDocument()
    expect(panel('Meetings per week').getByRole('table')).toBeInTheDocument()
  })

  it('shows the project manager the review queue and overdue tasks', async () => {
    await openAs('pm@omis.test')
    expect(screen.getByRole('group', { name: 'Waiting for your review' })).toHaveTextContent('1')
    expect(screen.getByRole('group', { name: 'Overdue' })).toHaveTextContent('Overdue2')
    expect(panel('Open tasks per person').getByText('Hamza Raza')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open review queue' })).toHaveAttribute(
      'href',
      '/tasks/review',
    )
  })

  it('shows an employee their week and the live meeting to join', async () => {
    await openAs('employee@omis.test')
    expect(screen.getByRole('heading', { name: 'Your week, Hamza' })).toBeInTheDocument()
    expect(panel('My tasks').getByText('Fix OTP timeout on Android')).toBeInTheDocument()
    expect(panel('My tasks').getByText('Overdue')).toBeInTheDocument()
    expect(panel('Happening now').getByRole('link', { name: 'Join meeting' })).toHaveAttribute(
      'href',
      '/meetings/m-4/join',
    )
  })

  it('shows the marketing manager their meetings and department work', async () => {
    await openAs('marketing@omis.test')
    expect(panel('Your meetings').getByText('Ramzan campaign review')).toBeInTheDocument()
    expect(panel('Tasks from your meetings').getByText('Completed')).toBeInTheDocument()
  })

  it('shows HR aggregate participation only, never people or content (BR-08)', async () => {
    await openAs('hr@omis.test')
    const table = panel('Participation by department').getByRole('table')
    expect(within(table).getByRole('rowheader', { name: 'Engineering' })).toBeInTheDocument()
    const main = screen.getByRole('main')
    for (const text of ['Hamza Raza', 'Bilal Ahmed', 'Sprint 13', 'Fix OTP', 'Zarai Bank']) {
      expect(within(main).queryByText(new RegExp(text))).toBeNull()
    }
  })

  it('shows the Super Admin system status without meeting content (BR-07)', async () => {
    await openAs('admin@omis.test')
    expect(panel('Users by role').getByText('CEO')).toBeInTheDocument()
    expect(screen.queryByText(/PayLink/)).toBeNull()
    expect(screen.queryByRole('region', { name: 'Meetings per week' })).toBeNull()
  })
})
