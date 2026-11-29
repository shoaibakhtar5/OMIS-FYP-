import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { logout } from '../api/auth'
import { isRemembered } from '../api/tokens'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { renderApp } from '../test/renderApp'

function fillIn(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('E-mail address'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('LoginPage', () => {
  it('signs in and sends the user to their role home page', async () => {
    renderApp('/login')
    fillIn('hr@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('heading', { name: 'Participation' })).toBeInTheDocument()
  })

  it('returns to the page the user first asked for', async () => {
    renderApp('/tasks/review')
    fillIn('pm@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('heading', { name: 'Task review' })).toBeInTheDocument()
  })

  it('ignores the asked-for page when the role cannot open it', async () => {
    renderApp('/tasks/review')
    fillIn('employee@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  })

  it('shows an error for a wrong e-mail address or password', async () => {
    renderApp('/login')
    fillIn('nobody@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong e-mail address or password')
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('does not let a deactivated user in', async () => {
    renderApp('/login')
    fillIn('omar@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong e-mail address')
  })

  it('checks the fields before calling the server', () => {
    renderApp('/login')
    fillIn('not-an-email', 'short')
    submit()
    expect(screen.getByText(/Enter a valid e-mail address/)).toBeInTheDocument()
    expect(screen.getByText(/Passwords have at least 8 characters/)).toBeInTheDocument()
  })

  it('remembers the session only when asked', async () => {
    renderApp('/login')
    fillIn('ceo@omis.test', 'password1')
    fireEvent.click(screen.getByLabelText('Keep me signed in on this device'))
    submit()
    await screen.findByRole('heading', { name: 'Dashboard' })
    expect(isRemembered()).toBe(true)
  })
})
