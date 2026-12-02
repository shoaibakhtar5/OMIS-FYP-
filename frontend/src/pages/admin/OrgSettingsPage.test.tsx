import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getSettings } from '../../api/admin'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

/** Only the CEO changes the organization settings and reads its audit log. */
async function openAs(path: string) {
  const ceo = await login('ceo@omis.test', 'password1')
  renderApp(path, ceo)
}

beforeEach(async () => {
  // The demo audit log is dated 20-29 November 2026; "today" is the 29th.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T12:00:00+05:00'))
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('OrgSettingsPage', () => {
  it('loads the saved settings into the form', async () => {
    await openAs('/admin/settings')
    expect(await screen.findByLabelText('Organization name')).toHaveValue('Nexora Technologies')
    expect(screen.getByLabelText('Keep recordings for')).toHaveValue('30')
    expect(screen.getByRole('radio', { name: 'Mixed' })).toBeChecked()
  })

  it('warns before shortening retention and validates the number', async () => {
    await openAs('/admin/settings')
    const days = await screen.findByLabelText('Keep recordings for')
    fireEvent.change(days, { target: { value: '14' } })
    expect(screen.getByText(/deletes stored recordings older than 14 days/)).toBeInTheDocument()

    fireEvent.change(days, { target: { value: '2.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(screen.getByText('Enter a whole number of days (0 or more).')).toBeInTheDocument()
  })

  it('checks every field and saves nothing while one is wrong', async () => {
    await openAs('/admin/settings')
    fireEvent.change(await screen.findByLabelText('Organization name'), { target: { value: ' ' } })
    fireEvent.change(screen.getByLabelText('Keep recordings for'), { target: { value: '400' } })
    fireEvent.change(screen.getByLabelText('Consent text'), { target: { value: 'Too short' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    expect(screen.getByText('Enter the organization name.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Organization name')).toHaveFocus())
    expect(screen.getByText('Enter a number of days from 0 to 365.')).toBeInTheDocument()
    expect(
      screen.getByText('Write a consent message of at least 20 characters.'),
    ).toBeInTheDocument()
    const saved = await getSettings()
    expect(saved.organizationName).toBe('Nexora Technologies')
    expect(saved.retentionDays).toBe(30)

    fireEvent.change(screen.getByLabelText('Keep recordings for'), { target: { value: '-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(screen.getByText('Enter a whole number of days (0 or more).')).toBeInTheDocument()
  })

  it('saves the settings and records the change in the audit log', async () => {
    await openAs('/admin/settings')
    fireEvent.change(await screen.findByLabelText('Keep recordings for'), {
      target: { value: '14' },
    })
    fireEvent.click(screen.getByRole('radio', { name: 'English' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    // UC-06 2.c: shortening retention asks for confirmation first.
    const confirm = await screen.findByRole('dialog', { name: 'Shorten the retention period?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Save and shorten' }))

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument()
    const saved = await getSettings()
    expect(saved).toMatchObject({ retentionDays: 14, defaultLanguage: 'en' })
  })

  /** Rows only: the action names also appear as options in the Action filter. */
  function tableOf(log: HTMLElement) {
    return within(within(log).getByRole('table'))
  }

  it('saves a longer retention without asking', async () => {
    await openAs('/admin/settings')
    fireEvent.change(await screen.findByLabelText('Keep recordings for'), {
      target: { value: '60' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows recent audit entries with names and an unknown actor', async () => {
    await openAs('/admin/audit-log')
    const log = await screen.findByRole('region', { name: 'Audit log' })
    await waitFor(() => expect(tableOf(log).getByText('login_failed')).toBeInTheDocument())
    const failedRow = tableOf(log).getByText('login_failed').closest('tr') as HTMLElement
    expect(within(failedRow).getByText('Unknown')).toBeInTheDocument()
    await waitFor(() => expect(tableOf(log).getAllByText('Sana Malik').length).toBeGreaterThan(0))
  })

  it('filters the audit log by who did it (SC-12)', async () => {
    await openAs('/admin/audit-log')
    const log = await screen.findByRole('region', { name: 'Audit log' })
    fireEvent.change(within(log).getByLabelText('Period'), { target: { value: 'all' } })
    await waitFor(() => expect(tableOf(log).getByText('Fatima Noor')).toBeInTheDocument())

    const who = within(log).getByLabelText('Who')
    await waitFor(() =>
      expect(within(who).getByRole('option', { name: 'Ayesha Khan' })).toBeInTheDocument(),
    )
    fireEvent.change(who, { target: { value: 'u-ceo' } })
    await waitFor(() => expect(tableOf(log).queryByText('Fatima Noor')).toBeNull())
    expect(tableOf(log).getAllByText('Ayesha Khan').length).toBeGreaterThan(0)
    expect(tableOf(log).getByText('recording_uploaded')).toBeInTheDocument()
  })

  it('filters the audit log by action and period', async () => {
    await openAs('/admin/audit-log')
    const log = await screen.findByRole('region', { name: 'Audit log' })
    await waitFor(() => expect(tableOf(log).getByText('login_failed')).toBeInTheDocument())

    fireEvent.change(within(log).getByLabelText('Action'), { target: { value: 'role_changed' } })
    fireEvent.change(within(log).getByLabelText('Period'), { target: { value: 'all' } })
    await waitFor(() => expect(tableOf(log).queryByText('login_failed')).not.toBeInTheDocument())
    expect(tableOf(log).getByText('Usman Tariq')).toBeInTheDocument()

    fireEvent.change(within(log).getByLabelText('Period'), { target: { value: '1' } })
    expect(
      await within(log).findByText('Nothing was recorded for these filters.'),
    ).toBeInTheDocument()
  })
})
