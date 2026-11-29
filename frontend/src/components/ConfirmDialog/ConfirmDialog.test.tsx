import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ConfirmDialog from './ConfirmDialog'

describe('ConfirmDialog', () => {
  it('confirms or cancels', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <ConfirmDialog
        open
        title="Deactivate user?"
        confirmLabel="Deactivate"
        danger
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        They will not be able to log in.
      </ConfirmDialog>,
    )
    expect(screen.getByRole('dialog', { name: 'Deactivate user?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onCancel).toHaveBeenCalledOnce()
  })
})
