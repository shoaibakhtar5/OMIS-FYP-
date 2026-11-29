import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { logout } from '../api/auth'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { renderApp } from '../test/renderApp'

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function fillForm(email: string, password: string, confirm = password) {
  fill('Organization name', 'Margalla Systems')
  fill('Your name', 'Zainab Noor')
  fill('E-mail address', email)
  fill('Password', password)
  fill('Confirm password', confirm)
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('RegisterPage', () => {
  it('ticks the password rules while typing', () => {
    renderApp('/register')
    fill('Password', 'abcdefgh')
    const rules = screen.getByRole('list', { name: 'Password rules' })
    expect(rules).toHaveTextContent('8 or more characters (done)')
    expect(rules).toHaveTextContent('A letter (done)')
    expect(rules).toHaveTextContent('A digit (missing)')
  })

  it('shows field errors for a weak or mismatched password', () => {
    renderApp('/register')
    fillForm('zainab@margalla.pk', 'abcdefgh', 'abcdefgx')
    fireEvent.click(screen.getByRole('button', { name: 'Register organization' }))
    expect(screen.getByText('The password needs: a digit.')).toBeInTheDocument()
    expect(screen.getByText('The two passwords do not match.')).toBeInTheDocument()
  })

  it('flags an e-mail address that is already registered', async () => {
    renderApp('/register')
    fillForm('ceo@omis.test', 'abcdefg1')
    fireEvent.click(screen.getByRole('button', { name: 'Register organization' }))
    expect(await screen.findByText(/already registered/)).toBeInTheDocument()
  })

  it('registers and lands the new Super Admin on the Users page', async () => {
    renderApp('/register')
    fillForm('zainab@margalla.pk', 'abcdefg1')
    fireEvent.click(screen.getByRole('button', { name: 'Register organization' }))
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument()
  })
})
