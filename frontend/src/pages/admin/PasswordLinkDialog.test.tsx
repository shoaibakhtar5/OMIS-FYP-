import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MOCK_USERS } from '../../mocks/users'
import PasswordLinkDialog from './PasswordLinkDialog'

const user = MOCK_USERS.EMPLOYEE
const expiresAt = '2026-12-01T10:30:00Z'

describe('PasswordLinkDialog (FR-UM-10)', () => {
  it('shows the link to copy when it was not e-mailed', () => {
    render(
      <PasswordLinkDialog
        user={user}
        link={{ link: '/reset-password?token=abc', expiresAt, emailSent: false }}
        isNew={false}
        onClose={() => {}}
      />,
    )
    expect(screen.getByText(/the link was not sent/)).toBeInTheDocument()
    expect(screen.getByLabelText('One-time password link')).toHaveValue(
      `${window.location.origin}/reset-password?token=abc`,
    )
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
    // The date matters: invitation links last 7 days (expiresAt is 10:30 UTC).
    expect(screen.getByText('It works once and expires on Tue 1 Dec · 15:30.')).toBeInTheDocument()
  })

  it('only confirms the e-mail when the server leaves the link out', () => {
    render(
      <PasswordLinkDialog
        user={user}
        link={{ link: null, expiresAt, emailSent: true }}
        isNew={false}
        onClose={() => {}}
      />,
    )
    expect(screen.getByText(`The link was sent to ${user.email}.`)).toBeInTheDocument()
    expect(screen.queryByLabelText('One-time password link')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })
})
