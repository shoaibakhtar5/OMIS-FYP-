import { afterEach, describe, expect, it, vi } from 'vitest'
import { idleMs, trackActivity } from './activity'

afterEach(() => {
  vi.useRealTimers()
})

describe('user activity (NFR-SEC-14)', () => {
  it('resets the idle time on clicks and typing, not on time passing', () => {
    vi.useFakeTimers()
    trackActivity(window)

    window.dispatchEvent(new Event('pointerdown'))
    vi.advanceTimersByTime(5 * 60_000)
    expect(idleMs()).toBe(5 * 60_000)

    window.dispatchEvent(new Event('keydown'))
    expect(idleMs()).toBe(0)
  })
})
