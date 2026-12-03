import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { saveSettings } from '../../api/admin'
import { DEFAULT_RECORDING_NOTICE } from '../../lib/meetings'
import { MOCK_SETTINGS } from '../../mocks/data'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import CurrentUserProvider from '../../routes/CurrentUserProvider'
import type { User } from '../../types'
import RecordingNotice from './RecordingNotice'

function renderNotice(user: User) {
  render(
    <CurrentUserProvider initialUser={user}>
      <RecordingNotice />
    </CurrentUserProvider>,
  )
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('recording notice (BR-05)', () => {
  it('shows the text from the organization settings', async () => {
    renderNotice(await login('employee@omis.test', 'password1'))
    expect(screen.getByText(MOCK_SETTINGS.consentText, { exact: false })).toBeInTheDocument()
  })

  it('shows the new text after the CEO changes it', async () => {
    await login('ceo@omis.test', 'password1')
    const text = 'Meetings at Nexora are recorded for the minutes and deleted after 30 days.'
    await saveSettings({ ...MOCK_SETTINGS, consentText: text })
    renderNotice(await login('employee@omis.test', 'password1'))
    expect(screen.getByText(text, { exact: false })).toBeInTheDocument()
  })

  it('falls back to the standard text when the organization wrote none', async () => {
    const employee = await login('employee@omis.test', 'password1')
    renderNotice({ ...employee, consentText: '  ' })
    expect(screen.getByText(DEFAULT_RECORDING_NOTICE, { exact: false })).toBeInTheDocument()
  })
})
