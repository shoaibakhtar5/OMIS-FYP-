import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import Tabs from './Tabs'

function Harness() {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a')
  return (
    <Tabs
      label="Sections"
      idPrefix="t"
      tabs={[
        { id: 'a', label: 'Summary' },
        { id: 'b', label: 'Decisions', count: 3 },
        { id: 'c', label: 'Risks' },
      ]}
      value={value}
      onChange={setValue}
    />
  )
}

describe('Tabs', () => {
  it('marks the chosen tab and changes on click', () => {
    render(<Harness />)
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Decisions 3' }))
    expect(screen.getByRole('tab', { name: 'Decisions 3' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('moves with the arrow keys and wraps around', () => {
    render(<Harness />)
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Summary' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Risks' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Risks' })).toHaveFocus()
  })

  it('jumps to the first and last tab with Home and End', () => {
    render(<Harness />)
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Summary' }), { key: 'End' })
    expect(screen.getByRole('tab', { name: 'Risks' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Risks' }), { key: 'Home' })
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveFocus()
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
  })
})
