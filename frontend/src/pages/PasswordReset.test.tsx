import { fireEvent, render, screen } from '@testing-library/react'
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
  it('opens from the login page and answers the same for any address', async () => {
    renderApp('/login')
    fireEvent.click(screen.getByRole('link', { name: 'Forgot password?' }))
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'nobody@omis.test' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(
      await screen.findByText(/If the address is registered, a reset link has been sent/),
    ).toBeInTheDocument()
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
    expect(screen.getByRole('link', { name: 'Send a new link' })).toBeInTheDocument()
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
