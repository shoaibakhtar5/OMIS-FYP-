import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string) {
  const user = await login(email, 'password1')
  renderApp('/tasks/mine', user)
  await screen.findByRole('table')
}

function rowOf(title: string) {
  return screen.getByRole('button', { name: title }).closest('tr') as HTMLElement
}

/** Names of the action buttons in a row, e.g. ["Start", "Complete"]. */
function actionsIn(title: string) {
  return within(rowOf(title))
    .queryAllByRole('button')
    .map((b) => b.textContent)
    .filter((text) => text !== title)
}

beforeEach(async () => {
  // Only the clock is fixed, so due dates are judged against the demo "today".
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T07:00:00Z'))
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('MyTasksPage (SC-10)', () => {
  it('lists only the tasks assigned to the user, never suggested ones (BR-02)', async () => {
    await openAs('employee@omis.test')
    expect(screen.getByRole('button', { name: 'Fix OTP timeout on Android' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Design Ramzan website banners' })).toBeVisible()
    expect(screen.queryByText('Draft OpenAPI spec for wallet top-up endpoints')).toBeNull()
  })

  it('offers only the status changes the rules allow', async () => {
    await openAs('employee@omis.test')
    expect(actionsIn('Design Ramzan website banners')).toEqual(['Start', 'Complete'])
    expect(actionsIn('Fix OTP timeout on Android')).toEqual(['Complete'])

    fireEvent.click(screen.getByRole('button', { name: 'Complete Fix OTP timeout on Android' }))
    expect(await screen.findByText('“Fix OTP timeout on Android” completed.')).toBeInTheDocument()
    expect(actionsIn('Fix OTP timeout on Android')).toEqual(['Reopen'])
  })

  it('walks a task through every allowed change: start, complete, reopen, complete', async () => {
    await openAs('employee@omis.test')
    const title = 'Design Ramzan website banners'
    const steps: [string, string, string[]][] = [
      ['Start', 'started', ['Complete']],
      ['Complete', 'completed', ['Reopen']],
      ['Reopen', 'reopened', ['Complete']],
      ['Complete', 'completed', ['Reopen']],
    ]
    expect(actionsIn(title)).toEqual(['Start', 'Complete'])
    for (const [action, verb, next] of steps) {
      fireEvent.click(screen.getByRole('button', { name: `${action} ${title}` }))
      expect(await screen.findByText(`“${title}” ${verb}.`)).toBeInTheDocument()
      expect(actionsIn(title)).toEqual(next)
    }
    // Never offered to an assignee: approve, reject or going back to Suggested.
    for (const label of ['Approve', 'Reject', 'Suggested']) {
      expect(screen.queryByRole('button', { name: new RegExp(`^${label}`) })).toBeNull()
    }
  })

  it('groups the tasks by status', async () => {
    await openAs('employee@omis.test')
    fireEvent.click(screen.getByRole('tab', { name: 'In progress 1' }))
    expect(screen.getByRole('button', { name: 'Fix OTP timeout on Android' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Design Ramzan website banners' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Completed 0' }))
    expect(screen.getByText('No tasks in this group.')).toBeInTheDocument()
  })

  it('highlights overdue and soon-due tasks', async () => {
    await openAs('employee@omis.test')
    const overdue = within(rowOf('Fix OTP timeout on Android'))
    expect(overdue.getByText('Overdue')).toBeInTheDocument()
    expect(overdue.getByText('(overdue)')).toBeInTheDocument()
    const later = within(rowOf('Design Ramzan website banners'))
    expect(later.queryByText('Overdue')).toBeNull()
  })

  it('shows where the task came from and its history', async () => {
    await openAs('employee@omis.test')
    fireEvent.click(screen.getByRole('button', { name: 'Fix OTP timeout on Android' }))
    const panel = screen.getByRole('region', { name: 'Selected task' })
    expect(
      await within(panel).findByText(
        'The OTP timeout on Android is still open. It fails when the app goes to the background.',
      ),
    ).toBeInTheDocument()
    expect(within(panel).getByText('Approved by Bilal Ahmed')).toBeInTheDocument()
    expect(within(panel).getByText('Started by you')).toBeInTheDocument()
  })
})
