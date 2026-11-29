import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import AvatarStack from './AvatarStack'

describe('AvatarStack', () => {
  it('shows a few avatars, a +N counter and every name for screen readers', () => {
    const names = ['Bilal Ahmed', 'Hamza Raza', 'Ayesha Khan', 'Usman Tariq', 'Fatima Noor']
    const { container } = render(<AvatarStack names={names} max={3} />)
    expect(container).toHaveTextContent('BA')
    expect(container).toHaveTextContent('+2')
    expect(screen.getByText(names.join(', '))).toBeInTheDocument()
  })
})
