import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Avatar from './Avatar'
import { colorFor, initials } from './avatarUtils'

describe('Avatar', () => {
  it('shows up to two initials', () => {
    expect(initials('Ayesha Khan')).toBe('AK')
    expect(initials('Muhammad Bilal Ahmed')).toBe('MB')
    const { container } = render(<Avatar name="Hamza Raza" />)
    expect(container).toHaveTextContent('HR')
  })

  it('always gives the same name the same color', () => {
    expect(colorFor('Sana Malik')).toBe(colorFor('Sana Malik'))
  })
})
