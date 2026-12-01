import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { listNotifications } from '../../api/notifications'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string, path = '/notifications') {
  const user = await login(email, 'password1')
  renderApp(path, user)
}

function list() {
  return screen.getByRole('list', { name: 'Notifications, newest first' })
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('NotificationsPage (SC-14, Extended)', () => {
  it('lists the notifications newest first with the unread ones marked', async () => {
    await openAs('employee@omis.test')
    expect(await screen.findByText('2 unread')).toBeInTheDocument()
    const items = within(list()).getAllByRole('button')
    expect(items[0]).toHaveTextContent('You were invited to a meeting.')
    expect(items[1]).toHaveTextContent('A task was assigned to you.')
    expect(items[0]).toHaveTextContent('(unread)')
  })

  it('marks a notification read and goes to its target when opened', async () => {
    await openAs('employee@omis.test')
    fireEvent.click(await screen.findByRole('button', { name: /A task was assigned to you/ }))
    expect(await screen.findByRole('heading', { name: 'My tasks' })).toBeInTheDocument()
    const after = await listNotifications()
    expect(after.unreadCount).toBe(1)
  })

  it('marks everything as read', async () => {
    await openAs('employee@omis.test')
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    expect(await screen.findByText('0 unread')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled()
    expect(within(list()).queryByText('(unread)')).toBeNull()
  })

  it('says so when there are no notifications', async () => {
    await openAs('hr@omis.test')
    expect(await screen.findByText('No notifications yet.')).toBeInTheDocument()
  })
})

describe('notification bell in the header (SC-14)', () => {
  it('shows the unread count and updates after reading', async () => {
    await openAs('employee@omis.test', '/dashboard')
    const bell = await screen.findByRole('link', { name: 'Notifications, 2 unread' })
    fireEvent.click(bell)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Notifications' })).toBeInTheDocument(),
    )
  })
})
