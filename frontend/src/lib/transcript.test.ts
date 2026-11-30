import { describe, expect, it } from 'vitest'
import type { TranscriptSegment } from '../types'
import {
  firstOffset,
  formatOffset,
  segmentSpeaker,
  speakerLabelName,
  textDirection,
} from './transcript'

const people = [
  { id: 'u-pm', name: 'Bilal Ahmed' },
  { id: 'u-emp', name: 'Hamza Raza' },
]

describe('formatOffset', () => {
  it('shows hours, minutes and seconds', () => {
    expect(formatOffset(0)).toBe('00:00:00')
    expect(formatOffset(74_000)).toBe('00:01:14')
    expect(formatOffset(3_725_500)).toBe('01:02:05')
  })
})

describe('segmentSpeaker', () => {
  it('names the person directly in a live meeting', () => {
    const speaker = segmentSpeaker(
      { speakerUserId: 'u-pm', speakerLabel: null, speakerConfirmed: true },
      people,
      'LIVE',
    )
    expect(speaker).toEqual({ name: 'Bilal Ahmed', confirmed: true, anonymous: false })
  })

  it('shows the label of an unmapped upload voice', () => {
    expect(speakerLabelName('SPEAKER_00')).toBe('Speaker 1')
    const speaker = segmentSpeaker(
      { speakerUserId: null, speakerLabel: 'SPEAKER_02', speakerConfirmed: false },
      people,
      'UPLOAD',
    )
    expect(speaker).toEqual({ name: 'Speaker 3', confirmed: false, anonymous: true })
  })

  it('marks a mapped but unconfirmed upload voice', () => {
    const speaker = segmentSpeaker(
      { speakerUserId: 'u-emp', speakerLabel: 'SPEAKER_01', speakerConfirmed: false },
      people,
      'UPLOAD',
    )
    expect(speaker).toEqual({ name: 'Hamza Raza', confirmed: false, anonymous: false })
  })
})

describe('textDirection (UI-06)', () => {
  it('shows Urdu right to left and lets mixed text decide', () => {
    expect(textDirection('ur')).toEqual({ dir: 'rtl', lang: 'ur' })
    expect(textDirection('mixed').dir).toBe('auto')
    expect(textDirection('en')).toEqual({ dir: 'ltr', lang: 'en' })
  })
})

describe('firstOffset', () => {
  it('finds the earliest source passage', () => {
    const segments = [
      { id: 's1', startMs: 5000 },
      { id: 's2', startMs: 2000 },
      { id: 's3', startMs: 9000 },
    ] as TranscriptSegment[]
    expect(firstOffset(['s1', 's2'], segments)).toBe(2000)
    expect(firstOffset(['nope'], segments)).toBeNull()
  })
})
