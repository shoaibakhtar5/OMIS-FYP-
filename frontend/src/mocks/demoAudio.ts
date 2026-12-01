import type { TranscriptSegment } from '../types'

/*
  Demo audio for mock mode. The mock has no real recordings, so it builds a
  short WAV clip in the browser: a soft tone during every transcript passage,
  pitched per speaker, and silence in between. Playing "from a passage"
  therefore lands audibly on that passage. The real server returns a link to
  the stored recording instead (EP-23).
*/

const SAMPLE_RATE = 8000
/** Tone per speaker, in order of first appearance (Hz). */
const PITCHES = [262, 330, 392, 494, 587]
const VOLUME = 0.25
/** Fade in and out so tones do not click (seconds). */
const FADE = 0.05

/** Who is speaking: the user id for live tracks, the voice label for uploads. */
function speakerKey(segment: TranscriptSegment) {
  return segment.speakerUserId ?? segment.speakerLabel ?? 'unknown'
}

/** 8-bit mono PCM WAV bytes: a tone during each passage, silence elsewhere. */
export function demoWav(segments: TranscriptSegment[]): Uint8Array<ArrayBuffer> {
  const endMs = Math.max(0, ...segments.map((s) => s.endMs)) + 1000
  const samples = Math.ceil((endMs / 1000) * SAMPLE_RATE)
  const bytes = new Uint8Array(44 + samples)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) =>
    [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)))

  // Standard 44-byte WAV header for PCM, 1 channel, 8 bits per sample.
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE, true) // bytes per second
  view.setUint16(32, 1, true) // block align
  view.setUint16(34, 8, true) // bits per sample
  text(36, 'data')
  view.setUint32(40, samples, true)

  bytes.fill(128, 44) // 8-bit silence is the middle value
  const speakers: string[] = []
  for (const segment of segments) {
    const key = speakerKey(segment)
    if (!speakers.includes(key)) speakers.push(key)
    const pitch = PITCHES[speakers.indexOf(key) % PITCHES.length]
    const from = Math.floor((segment.startMs / 1000) * SAMPLE_RATE)
    const to = Math.min(samples, Math.floor((segment.endMs / 1000) * SAMPLE_RATE))
    for (let i = from; i < to; i++) {
      const t = (i - from) / SAMPLE_RATE
      const left = (to - i) / SAMPLE_RATE
      const fade = Math.min(1, t / FADE, left / FADE)
      const value = Math.sin(2 * Math.PI * pitch * t) * VOLUME * fade
      bytes[44 + i] = Math.round(128 + value * 127)
    }
  }
  return bytes
}

const cache = new Map<string, string>()

/**
 * A playable link for a recording's demo clip. Built once per recording.
 * Without blob URLs (the test environment) it returns a placeholder link.
 */
export function demoAudioUrl(recordingId: string, segments: TranscriptSegment[]): string {
  const cached = cache.get(recordingId)
  if (cached) return cached
  const url =
    typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([demoWav(segments)], { type: 'audio/wav' }))
      : `mock://recordings/${recordingId}`
  cache.set(recordingId, url)
  return url
}
