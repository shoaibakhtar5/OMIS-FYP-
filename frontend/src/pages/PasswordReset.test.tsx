import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../api/auth'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { renderApp } from '../test/renderApp'
import ResetPasswordPage from './ResetPasswordPage'

/** Shows the current address, to check what stays in the address bar. */
function CurrentAddress() {
  const location = useLocation()
  return <output data-testid="address">{location.pathname + location.search}</output>
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('password reset (UC-03)', () => {
  it('opens as a popup on the login page and answers the same for any address', async () => {
    renderApp('/login')
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    const dialog = screen.getByRole('dialog', { name: 'Reset your password' })
    fireEvent.change(within(dialog).getByLabelText('E-mail address'), {
      target: { value: 'nobody@omis.test' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send reset link' }))
    expect(
      await within(dialog).findByText(/If the address is registered, a reset link has been sent/),
    ).toBeInTheDocument()
    // The login page stays underneath.
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('fills in the address already typed on the login page', () => {
    renderApp('/login')
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'pm@omis.test' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    const dialog = screen.getByRole('dialog', { name: 'Reset your password' })
    expect(within(dialog).getByLabelText('E-mail address')).toHaveValue('pm@omis.test')
  })

  it('checks the address before sending and closes without logging in', () => {
    renderApp('/login')
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    const dialog = screen.getByRole('dialog', { name: 'Reset your password' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send reset link' }))
    expect(
      within(dialog).getByText('Enter a valid e-mail address, like name@company.com.'),
    ).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // The login form did not send anything, so it shows no errors.
    expect(screen.queryByText('Enter your e-mail address.')).not.toBeInTheDocument()
  })

  it('sends the old /forgot-password address to the popup on the login page', () => {
    renderApp('/forgot-password')
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    const dialog = screen.getByRole('dialog', { name: 'Reset your password' })
    // Closing it forgets the note, so it stays closed afterwards.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('sets a password from an invitation link, then the user can log in', async () => {
    renderApp('/reset-password?token=mock-reset-u-areeba')
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'abcdefg1' } })
    fireEvent.change(screen.getByLabelText('Repeat the password'), {
      target: { value: 'abcdefg1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    expect(await screen.findByText('Your password is set. You can log in now.')).toBeInTheDocument()
    expect((await login('areeba@omis.test', 'abcdefg1')).status).toBe('ACTIVE')
  })

  it('removes the one-time token from the address bar but still uses it', () => {
    render(
      <MemoryRouter initialEntries={['/reset-password?token=mock-reset-u-emp']}>
        <Routes>
          <Route
            path="/reset-password"
            element={
              <>
                <ResetPasswordPage />
                <CurrentAddress />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('address')).toHaveTextContent(/^\/reset-password$/)
    expect(screen.getByRole('button', { name: 'Set password' })).toBeInTheDocument()
  })

  it('checks the password rules and the repeat before sending', () => {
    renderApp('/reset-password?token=mock-reset-u-emp')
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'abcdefgh' } })
    fireEvent.change(screen.getByLabelText('Repeat the password'), {
      target: { value: 'abcdefgx' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    expect(screen.getByText('The password needs: a digit.')).toBeInTheDocument()
    expect(screen.getByText('The two passwords do not match.')).toBeInTheDocument()
  })

  it('offers a new link when the link is not valid (UC-03 4.a)', async () => {
    renderApp('/reset-password?token=made-up')
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'abcdefg1' } })
    fireEvent.change(screen.getByLabelText('Repeat the password'), {
      target: { value: 'abcdefg1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    expect(await screen.findByText(/This link is no longer valid/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Send a new link' }))
    expect(await screen.findByRole('dialog', { name: 'Reset your password' })).toBeInTheDocument()
  })

  it('also opens from the /setup-password links the server sends for invitations', async () => {
    renderApp('/setup-password?token=mock-reset-u-areeba')
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'abcdefg1' } })
    fireEvent.change(screen.getByLabelText('Repeat the password'), {
      target: { value: 'abcdefg1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    expect(await screen.findByText('Your password is set. You can log in now.')).toBeInTheDocument()
  })
})
