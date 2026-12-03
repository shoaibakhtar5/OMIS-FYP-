import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../api/auth'
import { ApiRequestError } from '../api/errors'
import { getMeeting, listMeetings } from '../api/meetings'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { renderApp } from '../test/renderApp'

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

/** A meeting of the organization that the employee did not take part in. */
async function meetingHiddenFromEmployee() {
  await login('ceo@omis.test', 'password1')
  const all = await listMeetings({ pageSize: 100 })
  await login('employee@omis.test', 'password1')
  for (const meeting of all.items) {
    const refused = await getMeeting(meeting.id).then(
      () => false,
      (error) => error instanceof ApiRequestError && error.status === 403,
    )
    if (refused) return meeting
  }
  throw new Error('Every meeting is open to the employee')
}

describe('403 from the server', () => {
  it('shows a clear "No access" page instead of the meeting', async () => {
    const hidden = await meetingHiddenFromEmployee()
    const employee = await login('employee@omis.test', 'password1')
    renderApp(`/meetings/${hidden.id}`, employee)
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument()
    expect(screen.getByText(/You are not allowed to see this/)).toBeInTheDocument()
    expect(screen.queryByText(hidden.title)).toBeNull()
    // Still signed in: a 403 refuses one page, it does not end the session.
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })
})
