import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { MOCK_USERS } from '../../mocks/users'
import { renderApp } from '../../test/renderApp'

/** The CEO and the HR Manager manage the organization's users. */
async function openUsersPage(email = 'ceo@omis.test') {
  const me = await login(email, 'password1')
  renderApp('/admin/users', me)
  await screen.findByText('Hamza Raza')
}

function rowOf(name: string) {
  return screen.getByText(name).closest('tr') as HTMLElement
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('UsersPage', () => {
  it('lists every user with role, department and status', async () => {
    await openUsersPage()
    expect(within(rowOf('Hamza Raza')).getByText('Engineering')).toBeInTheDocument()
    expect(within(rowOf('Areeba Shah')).getByText('Invited')).toBeInTheDocument()
    expect(within(rowOf('Omar Farooq')).getByText('Deactivated')).toBeInTheDocument()
    expect(screen.getByText('7 of 7 users')).toBeInTheDocument()
  })

  it('shows only this organization, without the platform Super Admin', async () => {
    await openUsersPage()
    expect(screen.queryByText(MOCK_USERS.SUPER_ADMIN.name)).not.toBeInTheDocument()
    expect(screen.queryByText('Zainab Iqbal')).not.toBeInTheDocument()
  })

  it('searches by name or e-mail and filters by role', async () => {
    await openUsersPage()
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'usman' } })
    expect(screen.getByText('1 of 7 users')).toBeInTheDocument()
    expect(screen.getByText('Usman Tariq')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'EMPLOYEE' } })
    expect(screen.getByText('3 of 7 users')).toBeInTheDocument()
    expect(screen.queryByText('Fatima Noor')).not.toBeInTheDocument()
  })

  it('validates the add-user form before sending', async () => {
    await openUsersPage()
    fireEvent.click(screen.getByRole('button', { name: '+ Add user' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a user' })
    fireEvent.change(within(dialog).getByLabelText('E-mail address'), {
      target: { value: 'hr@omis.test' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }))

    expect(within(dialog).getByText('Enter the full name.')).toBeInTheDocument()
    expect(
      within(dialog).getByText('A user with this e-mail address already exists.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('Choose a role.')).toBeInTheDocument()
  })

  it('rejects a malformed e-mail address and a long department', async () => {
    await openUsersPage()
    fireEvent.click(screen.getByRole('button', { name: '+ Add user' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a user' })
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Zara Iqbal' } })
    fireEvent.change(within(dialog).getByLabelText('E-mail address'), {
      target: { value: 'zara@omis' },
    })
    fireEvent.change(within(dialog).getByLabelText('Role'), { target: { value: 'EMPLOYEE' } })
    fireEvent.change(within(dialog).getByLabelText('Department (optional)'), {
      target: { value: 'x'.repeat(61) },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }))

    expect(within(dialog).getByText(/valid e-mail address/i)).toBeInTheDocument()
    expect(within(dialog).getByText('Keep the department under 60 characters.')).toBeInTheDocument()
    // Nothing was sent: the dialog stays open and the list is unchanged.
    expect(screen.getByRole('dialog', { name: 'Add a user' })).toBeInTheDocument()
    expect(screen.getByText('7 of 7 users')).toBeInTheDocument()
  })

  it('invites a user, who then shows as Invited', async () => {
    await openUsersPage()
    fireEvent.click(screen.getByRole('button', { name: '+ Add user' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a user' })
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Zara Iqbal' } })
    fireEvent.change(within(dialog).getByLabelText('E-mail address'), {
      target: { value: 'zara@omis.test' },
    })
    fireEvent.change(within(dialog).getByLabelText('Role'), { target: { value: 'EMPLOYEE' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }))

    // E-mail is not configured in mock mode, so the one-time link is shown (UC-04 step 3).
    const linkDialog = await screen.findByRole('dialog', { name: 'Zara Iqbal was invited' })
    const linkBox = within(linkDialog).getByLabelText('One-time password link') as HTMLInputElement
    expect(linkBox.value).toContain('/reset-password?token=')
    fireEvent.click(within(linkDialog).getByRole('button', { name: 'Done' }))
    expect(within(rowOf('Zara Iqbal')).getByText('Invited')).toBeInTheDocument()
  })

  it('changes a role from the edit form', async () => {
    await openUsersPage()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Hamza Raza' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Hamza Raza' })
    fireEvent.change(within(dialog).getByLabelText('Role'), {
      target: { value: 'PROJECT_MANAGER' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(within(rowOf('Hamza Raza')).getByText('Project Manager')).toBeInTheDocument(),
    )
  })

  it('asks for confirmation, then deactivates and reactivates', async () => {
    await openUsersPage()
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Hamza Raza' }))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Hamza Raza?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() =>
      expect(within(rowOf('Hamza Raza')).getByText('Deactivated')).toBeInTheDocument(),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Reactivate Hamza Raza' }))
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Reactivate Hamza Raza?' })).getByRole('button', {
        name: 'Reactivate',
      }),
    )
    await waitFor(() => expect(within(rowOf('Hamza Raza')).getByText('Active')).toBeInTheDocument())
  })

  it('does not offer to deactivate yourself', async () => {
    await openUsersPage()
    expect(screen.getByRole('button', { name: `Edit ${MOCK_USERS.CEO.name}` })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: `Deactivate ${MOCK_USERS.CEO.name}` }),
    ).not.toBeInTheDocument()
  })

  it('lets the HR Manager manage users but leaves the CEO account to the CEO', async () => {
    await openUsersPage('hr@omis.test')
    expect(within(rowOf(MOCK_USERS.CEO.name)).getByText('Managed by the CEO')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: `Edit ${MOCK_USERS.CEO.name}` }),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '+ Add user' }))
    const roles = within(screen.getByRole('dialog', { name: 'Add a user' })).getByLabelText('Role')
    const options = within(roles)
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(options).toContain('Employee')
    expect(options).not.toContain('CEO')
    expect(options).not.toContain('Super Admin')
  })
})
