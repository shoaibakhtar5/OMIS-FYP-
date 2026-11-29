import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Textarea from './Textarea'

describe('Textarea', () => {
  it('links the label and shows an error', () => {
    render(<Textarea label="Consent text" error="Enter the consent text." />)
    const field = screen.getByLabelText('Consent text')
    expect(field.tagName).toBe('TEXTAREA')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription('Enter the consent text.')
  })
})
