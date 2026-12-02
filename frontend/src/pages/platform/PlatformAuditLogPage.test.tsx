import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

beforeEach(async () => {
  // The demo platform events are dated in November 2026.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T12:00:00+05:00'))
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('PlatformAuditLogPage (Super Admin)', () => {
  it('lists platform events with the organization they concern', async () => {
    const admin = await login('admin@omis.test', 'password1')
    renderApp('/platform/audit-log', admin)
    fireEvent.change(await screen.findByLabelText('Period'), { target: { value: 'all' } })
    expect(await screen.findByRole('cell', { name: 'organization_suspended' })).toBeInTheDocument()
    expect(screen.getAllByRole('cell', { name: 'Saffron Studio' }).length).toBeGreaterThan(0)
  })

  it('filters by organization', async () => {
    const admin = await login('admin@omis.test', 'password1')
    renderApp('/platform/audit-log', admin)
    fireEvent.change(await screen.findByLabelText('Period'), { target: { value: 'all' } })
    await screen.findByRole('cell', { name: 'organization_suspended' })
    await screen.findByRole('option', { name: 'Quick Cab Rentals' })
    fireEvent.change(screen.getByLabelText('Organization'), { target: { value: 'org-rej-1' } })
    await waitFor(() =>
      expect(
        screen.queryByRole('cell', { name: 'organization_suspended' }),
      ).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('cell', { name: 'organization_rejected' })).toBeInTheDocument()
  })
})
