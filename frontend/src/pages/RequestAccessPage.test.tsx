import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { login, logout } from '../api/auth'
import { listOrganizations } from '../api/platform'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { renderApp } from '../test/renderApp'

function fill(fields: Record<string, string>) {
  for (const [label, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
}

const REQUEST = {
  'Organization name': 'Kohsar Builders',
  'Your name': 'Rida Aslam',
  'Work e-mail address': 'rida@example.com',
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('RequestAccessPage (SC-02, platform model)', () => {
  it('is linked from the login page', () => {
    renderApp('/login')
    expect(screen.getByRole('link', { name: 'Request access' })).toHaveAttribute(
      'href',
      '/request-access',
    )
  })

  it('checks the fields before sending', () => {
    renderApp('/request-access')
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(screen.getAllByRole('textbox')[0]).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByRole('heading', { name: 'Request sent' })).not.toBeInTheDocument()
  })

  it('sends the request, which waits for the Super Admin', async () => {
    renderApp('/request-access')
    fill(REQUEST)
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByRole('heading', { name: 'Request sent' })).toBeInTheDocument()
    expect(screen.getByText(/rida@example.com receives a one-time link/)).toBeInTheDocument()

    await login('admin@omis.test', 'password1')
    const pending = await listOrganizations({ status: 'PENDING', q: 'Kohsar' })
    expect(pending.items[0]).toMatchObject({ contactName: 'Rida Aslam', status: 'PENDING' })
  })

  it('says when the e-mail address already has an account', async () => {
    renderApp('/request-access')
    fill({ ...REQUEST, 'Work e-mail address': 'ceo@omis.test' })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(
      await screen.findByText('An account with this e-mail address exists. Log in instead.'),
    ).toBeInTheDocument()
  })

  it('sends the old register address to the request page', () => {
    renderApp('/register')
    expect(
      screen.getByRole('heading', { name: 'Request access for your organization' }),
    ).toBeInTheDocument()
  })
})
