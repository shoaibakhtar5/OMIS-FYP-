import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import ParticipantPicker from './ParticipantPicker'

const PEOPLE = [
  { id: 'u-emp', name: 'Hamza Raza', detail: 'Employee' },
  { id: 'u-hr', name: 'Fatima Noor', detail: 'HR Manager' },
  { id: 'u-mkt', name: 'Usman Tariq', detail: 'Marketing Manager' },
]

function Harness({ initial = [] as string[] }) {
  const [value, setValue] = useState(initial)
  return (
    <ParticipantPicker label="Participants" people={PEOPLE} value={value} onChange={setValue} />
  )
}

describe('ParticipantPicker', () => {
  it('finds people by name and adds them as chips', () => {
    render(<Harness />)
    fireEvent.change(screen.getByLabelText('Participants'), { target: { value: 'ham' } })
    fireEvent.click(screen.getByRole('button', { name: /Hamza Raza/ }))
    expect(screen.getByRole('button', { name: 'Remove Hamza Raza' })).toBeInTheDocument()
    expect(screen.getByLabelText('Participants')).toHaveValue('')
  })

  it('does not offer someone who is already chosen', () => {
    render(<Harness initial={['u-emp']} />)
    fireEvent.change(screen.getByLabelText('Participants'), { target: { value: 'a' } })
    expect(screen.queryByRole('button', { name: /Hamza Raza.*add/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Fatima Noor/ })).toBeInTheDocument()
  })

  it('removes a chip and says when nobody matches', () => {
    render(<Harness initial={['u-hr']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Fatima Noor' }))
    expect(screen.queryByText('Fatima Noor')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Participants'), { target: { value: 'zzz' } })
    expect(screen.getByText(/No one in your organization matches/)).toBeInTheDocument()
  })
})
