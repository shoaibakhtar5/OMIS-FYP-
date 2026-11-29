import { afterEach, describe, expect, it, vi } from 'vitest'
import { levelOf, mediaErrorMessage, mediaProblem } from './media'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('mediaErrorMessage', () => {
  const error = (name: string) => new DOMException('failed', name)

  it('explains a blocked permission', () => {
    expect(mediaErrorMessage(error('NotAllowedError'), 'microphone')).toMatch(
      /Access to the microphone is blocked/,
    )
  })

  it('explains a missing device', () => {
    expect(mediaErrorMessage(error('NotFoundError'), 'camera')).toBe(
      'No camera was found. Connect one and try again.',
    )
  })

  it('explains a device in use', () => {
    expect(mediaErrorMessage(error('NotReadableError'), 'microphone')).toMatch(
      /in use by another app/,
    )
  })

  it('falls back to a general message', () => {
    expect(mediaErrorMessage(new Error('odd'), 'microphone')).toBe(
      'Could not start the microphone. Try again.',
    )
  })
})

describe('mediaProblem', () => {
  it('needs a secure page', () => {
    vi.stubGlobal('isSecureContext', false)
    expect(mediaProblem('microphone')).toMatch(/secure page/)
  })

  it('needs getUserMedia', () => {
    vi.stubGlobal('navigator', {})
    expect(mediaProblem('microphone')).toMatch(/cannot use a microphone/)
  })

  it('is fine when the browser supports media', () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => undefined } })
    expect(mediaProblem('camera')).toBeNull()
  })
})

describe('levelOf', () => {
  it('is 0 for silence and grows with loudness', () => {
    expect(levelOf(new Uint8Array(64).fill(128))).toBe(0)
    const quiet = levelOf(new Uint8Array(64).fill(138))
    const loud = levelOf(new Uint8Array(64).fill(170))
    expect(quiet).toBeGreaterThan(0)
    expect(loud).toBeGreaterThan(quiet)
    expect(levelOf(new Uint8Array(64).fill(255))).toBe(1)
  })
})
