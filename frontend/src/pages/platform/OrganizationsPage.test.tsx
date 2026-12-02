import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { listOrganizations } from '../../api/platform'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openOrganizations() {
  const admin = await login('admin@omis.test', 'password1')
  renderApp('/platform/organizations', admin)
  await screen.findByText('Margalla Foods')
}

function rowOf(name: string) {
  return screen.getByText(name).closest('tr') as HTMLElement
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('OrganizationsPage (Super Admin)', () => {
  it('shows the requests waiting for approval first', async () => {
    await openOrganizations()
    expect(screen.getByLabelText('Status')).toHaveValue('PENDING')
    expect(screen.getByText('Indus Logistics')).toBeInTheDocument()
    expect(screen.queryByText('Nexora Technologies')).not.toBeInTheDocument()
    expect(screen.getByText('2 organizations')).toBeInTheDocument()
  })

  it('shows every organization and searches by name', async () => {
    await openOrganizations()
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } })
    expect(await screen.findByText('Nexora Technologies')).toBeInTheDocument()
    expect(within(rowOf('Saffron Studio')).getByText('Suspended')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'saffron' } })
    await waitFor(() => expect(screen.getByText('1 organization')).toBeInTheDocument())
  })

  it('approves a request and shows the CEO one-time link', async () => {
    await openOrganizations()
    fireEvent.click(screen.getByRole('button', { name: 'Approve Margalla Foods' }))
    const confirm = screen.getByRole('dialog', { name: 'Approve Margalla Foods?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }))

    const linkDialog = await screen.findByRole('dialog', { name: /was invited$/ })
    const linkBox = within(linkDialog).getByLabelText('One-time password link') as HTMLInputElement
    expect(linkBox.value).toContain('token=')
    const active = await listOrganizations({ status: 'ACTIVE' })
    expect(active.items.map((o) => o.name)).toContain('Margalla Foods')
  })

  it('rejects a request with a reason', async () => {
    await openOrganizations()
    fireEvent.click(screen.getByRole('button', { name: 'Reject Indus Logistics' }))
    const dialog = screen.getByRole('dialog', { name: 'Reject Indus Logistics?' })
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), {
      target: { value: 'Please use a company e-mail address.' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject request' }))

    await waitFor(() => expect(screen.queryByText('Indus Logistics')).not.toBeInTheDocument())
    const rejected = await listOrganizations({ status: 'REJECTED', q: 'Indus' })
    expect(rejected.items[0].rejectionReason).toBe('Please use a company e-mail address.')
  })

  it('suspends an active organization after confirming', async () => {
    await openOrganizations()
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'ACTIVE' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend Nexora Technologies' }))
    const dialog = screen.getByRole('dialog', { name: 'Suspend Nexora Technologies?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }))

    await waitFor(() => expect(screen.queryByText('Nexora Technologies')).not.toBeInTheDocument())
    const suspended = await listOrganizations({ status: 'SUSPENDED' })
    expect(suspended.items.map((o) => o.name)).toContain('Nexora Technologies')
  })

  it('reactivates a suspended organization', async () => {
    await openOrganizations()
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'SUSPENDED' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate Saffron Studio' }))
    await waitFor(() => expect(screen.queryByText('Saffron Studio')).not.toBeInTheDocument())
    const active = await listOrganizations({ status: 'ACTIVE' })
    expect(active.items.map((o) => o.name)).toContain('Saffron Studio')
  })
})
