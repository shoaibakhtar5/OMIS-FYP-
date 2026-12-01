import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { getProfile, login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { MOCK_USERS, MOCK_WRONG_PASSWORD } from '../../mocks/users'
import { renderApp } from '../../test/renderApp'
import { ROLE_LABELS, ROLES, type Role } from '../../types'

async function openProfileAs(role: Role) {
  const user = await login(MOCK_USERS[role].email, 'password1')
  renderApp('/profile', user)
  await screen.findByRole('heading', { name: 'Profile' })
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function fillPasswords(current: string, next: string, repeat = next) {
  fill('Current password', current)
  fill('New password', next)
  fill('Repeat new password', repeat)
}

/** The app's top bar: the header that holds the "Log out" button. */
function topBar() {
  const header = screen.getByRole('button', { name: 'Log out' }).closest('header')
  return within(header as HTMLElement)
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('ProfilePage', () => {
  it.each(ROLES)('shows and saves the profile of the %s', async (role) => {
    const me = MOCK_USERS[role]
    await openProfileAs(role)

    expect(screen.getByLabelText('Name')).toHaveValue(me.name)
    expect(screen.getByLabelText('E-mail address')).toHaveValue(me.email)
    expect(screen.getByLabelText('Role')).toHaveValue(ROLE_LABELS[role])
    expect(screen.getByLabelText('Department')).toHaveValue(me.department ?? '')

    fill('Name', 'New Name')
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
    expect(topBar().getByText('New Name')).toBeInTheDocument()
  })

  it('saves name and department and shows the new name in the top bar', async () => {
    await openProfileAs('EMPLOYEE')
    expect(topBar().getByText('Hamza Raza')).toBeInTheDocument()

    fill('Name', '  Hamza Ali Raza ')
    fill('Department', 'Design')
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))

    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
    expect(topBar().getByText('Hamza Ali Raza')).toBeInTheDocument()
    expect(topBar().queryByText('Hamza Raza')).not.toBeInTheDocument()
    expect(await getProfile()).toMatchObject({ name: 'Hamza Ali Raza', department: 'Design' })
  })

  it('does not save an empty name', async () => {
    await openProfileAs('CEO')
    fill('Name', '   ')
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))

    expect(screen.getByText('Enter your name.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
    expect((await getProfile()).name).toBe('Ayesha Khan')
  })

  it('does not let the user edit the e-mail address or the role', async () => {
    await openProfileAs('PROJECT_MANAGER')
    const email = screen.getByLabelText('E-mail address')
    const role = screen.getByLabelText('Role')
    expect(email).toHaveAttribute('readonly')
    expect(role).toHaveAttribute('readonly')

    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
    expect(await getProfile()).toMatchObject({ email: 'pm@omis.test', role: 'PROJECT_MANAGER' })
  })

  it('needs the current password, the password rules and a matching repeat', async () => {
    await openProfileAs('HR_MANAGER')
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByText('Enter your current password.')).toBeInTheDocument()
    expect(screen.getByText('Choose a password.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Current password')).toHaveFocus())

    fillPasswords('oldpass123', 'abcdefgh', 'abcdefgx')
    const rules = screen.getByRole('list', { name: 'Password rules' })
    expect(rules).toHaveTextContent('A letter (done)')
    expect(rules).toHaveTextContent('A digit (missing)')
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByText('The password needs: a digit.')).toBeInTheDocument()
    expect(screen.getByText('The two passwords do not match.')).toBeInTheDocument()
    expect(screen.queryByText('Password changed.')).not.toBeInTheDocument()
  })

  it('changes the password and empties the form', async () => {
    await openProfileAs('MARKETING_MANAGER')
    fillPasswords('oldpass123', 'newpass123')
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    expect(await screen.findByText('Password changed.')).toBeInTheDocument()
    expect(screen.getByLabelText('Current password')).toHaveValue('')
    expect(screen.getByLabelText('New password')).toHaveValue('')
    // Still signed in after the change.
    expect(topBar().getByText('Usman Tariq')).toBeInTheDocument()
  })

  it('shows a wrong current password next to that field', async () => {
    await openProfileAs('SUPER_ADMIN')
    fillPasswords(MOCK_WRONG_PASSWORD, 'newpass123')
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    const current = screen.getByLabelText('Current password')
    expect(await screen.findByText('Your current password is not correct.')).toBeInTheDocument()
    expect(current).toHaveAccessibleDescription('Your current password is not correct.')
    await waitFor(() => expect(current).toHaveFocus())
    expect(screen.queryByText('Password changed.')).not.toBeInTheDocument()
  })
})
