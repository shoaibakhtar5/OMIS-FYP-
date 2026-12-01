import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Pagination from './Pagination'

describe('Pagination (UI-11)', () => {
  it('shows where the user is and moves between pages', () => {
    const onChange = vi.fn()
    render(<Pagination page={2} pageSize={20} total={45} onChange={onChange} noun="meetings" />)
    expect(screen.getByText('21–40 of 45 meetings')).toBeInTheDocument()
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onChange).toHaveBeenCalledWith(3)
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }))
    expect(onChange).toHaveBeenCalledWith(1)
  })

  it('disables the buttons at either end', () => {
    const { rerender } = render(
      <Pagination page={1} pageSize={20} total={45} onChange={() => {}} noun="meetings" />,
    )
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    rerender(<Pagination page={3} pageSize={20} total={45} onChange={() => {}} noun="meetings" />)
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(screen.getByText('41–45 of 45 meetings')).toBeInTheDocument()
  })

  it('is hidden when everything fits on one page', () => {
    render(<Pagination page={1} pageSize={20} total={12} onChange={() => {}} noun="meetings" />)
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull()
  })
})
