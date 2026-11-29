import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Checkbox from './Checkbox'

describe('Checkbox', () => {
  it('toggles when the label is clicked', () => {
    const onChange = vi.fn()
    render(<Checkbox label="Keep me signed in" onChange={onChange} />)
    fireEvent.click(screen.getByText('Keep me signed in'))
    expect(onChange).toHaveBeenCalledOnce()
    expect(screen.getByRole('checkbox', { name: 'Keep me signed in' })).toBeChecked()
  })
})
