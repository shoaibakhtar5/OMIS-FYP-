import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import Modal from './Modal'

describe('Modal', () => {
  it('renders nothing when closed', () => {
    render(
      <Modal open={false} title="Approve task" onClose={() => {}}>
        Body
      </Modal>,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows a labelled dialog and closes on Escape', () => {
    const onClose = vi.fn()
    render(
      <Modal open title="Approve task" onClose={onClose}>
        Body
      </Modal>,
    )
    expect(screen.getByRole('dialog', { name: 'Approve task' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps Tab inside the dialog and wraps around', () => {
    render(
      <Modal open title="Edit task" onClose={() => {}} footer={<button>Save</button>}>
        <input aria-label="Title" />
      </Modal>,
    )
    const close = screen.getByRole('button', { name: 'Close' })
    const save = screen.getByRole('button', { name: 'Save' })

    save.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(close).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(save).toHaveFocus()
  })

  it('gives the focus back to the button that opened it', () => {
    function Page() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <Modal open={open} title="Details" onClose={() => setOpen(false)}>
            Body
          </Modal>
        </>
      )
    }
    render(<Page />)
    const opener = screen.getByRole('button', { name: 'Open' })
    opener.focus()
    fireEvent.click(opener)
    expect(screen.getByRole('dialog')).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('does not take the focus from a field when the page re-renders', () => {
    function Page() {
      const [text, setText] = useState('')
      return (
        <Modal open title="Profile" onClose={() => {}}>
          <input aria-label="Name" value={text} onChange={(e) => setText(e.target.value)} />
        </Modal>
      )
    }
    render(<Page />)
    const field = screen.getByLabelText('Name')
    field.focus()
    fireEvent.change(field, { target: { value: 'A' } })
    expect(field).toHaveFocus()
  })
})
