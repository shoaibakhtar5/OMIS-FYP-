import { describe, expect, it } from 'vitest'
import type { TranscriptSegment } from '../types'
import { demoWav } from './demoAudio'

function segment(startMs: number, endMs: number, speakerUserId: string): TranscriptSegment {
  return {
    id: `s-${startMs}`,
    meetingId: 'm-1',
    seq: 1,
    startMs,
    endMs,
    text: 'Hello',
    language: 'en',
    speakerUserId,
    speakerLabel: null,
    speakerConfirmed: true,
    confidence: 0.9,
    lowConfidence: false,
    isOverlap: false,
  }
}

const RATE = 8000
const at = (bytes: Uint8Array, seconds: number) => bytes[44 + Math.round(seconds * RATE)]

describe('demo audio for mock mode', () => {
  const wav = demoWav([segment(1000, 2000, 'u-1'), segment(3000, 4000, 'u-2')])

  it('is a valid 8-bit mono WAV file covering the transcript plus a second', () => {
    const view = new DataView(wav.buffer)
    const text = (from: number) => String.fromCharCode(...wav.slice(from, from + 4))
    expect(text(0)).toBe('RIFF')
    expect(text(8)).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1) // mono
    expect(view.getUint32(24, true)).toBe(RATE)
    expect(view.getUint32(40, true)).toBe(5 * RATE) // 4 s of passages + 1 s
    expect(wav.length).toBe(44 + 5 * RATE)
  })

  it('is silent between passages and sounds during them', () => {
    expect(at(wav, 0.5)).toBe(128)
    expect(at(wav, 2.5)).toBe(128)
    const during = [...wav.slice(44 + 1.2 * RATE, 44 + 1.3 * RATE)]
    expect(Math.max(...during) - Math.min(...during)).toBeGreaterThan(20)
  })
})
