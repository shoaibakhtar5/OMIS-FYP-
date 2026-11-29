import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PageHeader from './PageHeader'

describe('PageHeader', () => {
  it('shows the eyebrow, title and actions', () => {
    render(<PageHeader eyebrow="Super Admin" title="Users" actions={<button>Add user</button>} />)
    expect(screen.getByText('Super Admin')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Users' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add user' })).toBeInTheDocument()
  })
})
