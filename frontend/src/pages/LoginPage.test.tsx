import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../api/auth'
import { getRefreshToken } from '../api/tokens'
import { handleMockRequest, mockSettings, resetMockData } from '../mocks/handlers'
import { MOCK_ORG_ID, MOCK_WRONG_PASSWORD } from '../mocks/users'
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
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  })

  it('shows the organization name from the profile in the header (UI-01)', async () => {
    renderApp('/login')
    fillIn('ceo@omis.test', 'password1')
    submit()
    // The top bar is the first header on the page.
    const [topBar] = await screen.findAllByRole('banner')
    expect(await within(topBar).findByText('Nexora Technologies')).toBeInTheDocument()
  })

  it('returns to the page the user first asked for', async () => {
    renderApp('/tasks/review')
    fillIn('pm@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('heading', { name: 'Review queue' })).toBeInTheDocument()
  })

  it('ignores the asked-for page when the role cannot open it', async () => {
    renderApp('/tasks/review')
    fillIn('employee@omis.test', 'password1')
    submit()
    // The employee dashboard greets the user by name.
    expect(await screen.findByRole('heading', { name: 'Your week, Hamza' })).toBeInTheDocument()
  })

  it('shows an error for a wrong e-mail address or password', async () => {
    renderApp('/login')
    fillIn('nobody@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect e-mail or password')
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('tells a deactivated user to contact the administrator', async () => {
    renderApp('/login')
    fillIn('omar@omis.test', 'password1')
    submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account is not active. Contact your administrator.',
    )
  })

  it('says how long a locked account stays locked', async () => {
    renderApp('/login')
    for (let i = 0; i < 5; i++) {
      fillIn('pm@omis.test', MOCK_WRONG_PASSWORD)
      submit()
      await screen.findByRole('alert')
    }
    expect(await screen.findByText(/locked .* Try again in 15 minutes/)).toBeInTheDocument()
  })

  it('checks the fields before calling the server', () => {
    renderApp('/login')
    fillIn('not-an-email', 'short')
    submit()
    expect(screen.getByText(/Enter a valid e-mail address/)).toBeInTheDocument()
    expect(screen.getByText(/Passwords have at least 8 characters/)).toBeInTheDocument()
  })

  it('reads the password hint together with the password field', () => {
    renderApp('/login')
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('At least 8 characters')
  })

  it('moves the focus to the first field with an error', async () => {
    renderApp('/login')
    fillIn('ayesha@omis.test', 'short')
    screen.getByRole('button', { name: 'Log in' }).focus()
    submit()
    await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus())
  })

  it('keeps the refresh token for this tab only, never in localStorage', async () => {
    renderApp('/login')
    expect(screen.queryByLabelText(/Keep me signed in/)).toBeNull()
    fillIn('ceo@omis.test', 'password1')
    submit()
    await screen.findByRole('heading', { name: /^Good \w+, Ayesha$/ })
    expect(getRefreshToken()).toBe(sessionStorage.getItem('omis-refresh-token'))
    expect(localStorage.getItem('omis-refresh-token')).toBeNull()
  })

  it('tells the user of a suspended organization why they cannot sign in', async () => {
    renderApp('/login')
    fillIn('saffron@omis.test', 'password1')
    submit()
    expect(await screen.findByText(/access to OMIS is suspended/)).toBeInTheDocument()
  })

  it('signs a user out with a clear message when their organization is suspended', async () => {
    const ceo = await login('ceo@omis.test', 'password1')
    renderApp('/meetings', ceo)
    await screen.findByRole('heading', { name: 'Meetings' })
    // The Super Admin suspends the organization while the CEO is signed in.
    await handleMockRequest(
      'POST',
      `/platform/organizations/${MOCK_ORG_ID}/suspend`,
      undefined,
      'mock-access-u-admin',
    )
    fireEvent.click(screen.getAllByRole('link', { name: 'Dashboard' })[0])
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(screen.getByText(/access to OMIS is suspended/)).toBeInTheDocument()
    expect(getRefreshToken()).toBeNull()
  })
})
