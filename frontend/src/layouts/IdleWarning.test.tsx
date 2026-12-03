import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noteActivity } from '../api/activity'
import IdleWarning from './IdleWarning'

const MINUTE = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  noteActivity()
})

afterEach(() => {
  vi.useRealTimers()
})

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('IdleWarning (NFR-SEC-14)', () => {
  it('warns at 28 minutes without activity, with a countdown', () => {
    render(<IdleWarning onLogout={vi.fn()} />)
    advance(27 * MINUTE)
    expect(screen.queryByRole('dialog')).toBeNull()
    advance(MINUTE + 1000)
    expect(screen.getByRole('dialog', { name: 'Are you still there?' })).toBeInTheDocument()
    expect(screen.getByText('1:59')).toBeInTheDocument()
  })

  it('keeps the user signed in when they choose to stay', () => {
    render(<IdleWarning onLogout={vi.fn()} />)
    advance(28 * MINUTE + 1000)
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    advance(27 * MINUTE)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('logs out from the warning', () => {
    const onLogout = vi.fn()
    render(<IdleWarning onLogout={onLogout} />)
    advance(28 * MINUTE + 1000)
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(onLogout).toHaveBeenCalled()
  })
})
