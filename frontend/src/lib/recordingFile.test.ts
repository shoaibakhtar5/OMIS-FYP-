import { describe, expect, it } from 'vitest'
import {
  checkDuration,
  checkRecordingFile,
  formatBytes,
  formatDuration,
  recordingFormat,
} from './recordingFile'

const MB = 1024 * 1024

describe('checkRecordingFile (FR-MM-07)', () => {
  it('accepts the supported formats in any letter case', () => {
    expect(checkRecordingFile({ name: 'vendor-call.M4A', size: 212 * MB })).toEqual({
      ok: true,
      format: 'm4a',
    })
    for (const name of ['a.mp3', 'a.wav', 'a.ogg', 'a.webm']) {
      expect(checkRecordingFile({ name, size: MB }).ok).toBe(true)
    }
  })

  it('refuses other file types', () => {
    expect(checkRecordingFile({ name: 'notes.pdf', size: MB })).toEqual({
      ok: false,
      error: 'Use an MP3, WAV, M4A, OGG or WebM file.',
    })
    expect(recordingFormat('recording')).toBeNull()
  })

  it('refuses a file over 500 MB and an empty file', () => {
    const big = checkRecordingFile({ name: 'a.wav', size: 501 * MB })
    expect(big.ok).toBe(false)
    expect(!big.ok && big.error).toMatch(/limit is 500 MB/)
    expect(checkRecordingFile({ name: 'a.wav', size: 0 }).ok).toBe(false)
    expect(checkRecordingFile({ name: 'a.wav', size: 500 * MB }).ok).toBe(true)
  })
})

describe('checkDuration', () => {
  it('allows up to three hours and unknown lengths', () => {
    expect(checkDuration(3 * 3600)).toBeNull()
    expect(checkDuration(null)).toBeNull()
    expect(checkDuration(3 * 3600 + 60)).toMatch(/limit is 3 hours/)
  })
})

describe('formatting', () => {
  it('formats sizes and lengths like the wireframe', () => {
    expect(formatBytes(212 * MB)).toBe('212 MB')
    expect(formatBytes(1.5 * MB)).toBe('1.5 MB')
    expect(formatBytes(300 * 1024)).toBe('300 KB')
    expect(formatDuration(68 * 60)).toBe('1 h 08 min')
    expect(formatDuration(45 * 60)).toBe('45 min')
  })
})
