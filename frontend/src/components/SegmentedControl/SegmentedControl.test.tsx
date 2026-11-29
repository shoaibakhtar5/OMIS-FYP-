import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SegmentedControl from './SegmentedControl'

describe('SegmentedControl', () => {
  it('works as a labelled radio group', () => {
    const onChange = vi.fn()
    render(
      <SegmentedControl
        label="Default meeting language"
        value="en"
        onChange={onChange}
        options={[
          { value: 'en', label: 'English' },
          { value: 'ur', label: 'اردو', lang: 'ur' },
        ]}
      />,
    )
    const group = screen.getByRole('group', { name: 'Default meeting language' })
    expect(group).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'English' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'اردو' }))
    expect(onChange).toHaveBeenCalledWith('ur')
  })
})
