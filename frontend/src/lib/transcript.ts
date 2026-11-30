import type { RecordingSource, TranscriptLanguage, TranscriptSegment, UserRef } from '../types'

/** 74_000 -> "00:01:14", the time from the start of the recording. */
export function formatOffset(ms: number): string {
  const total = Math.floor(ms / 1000)
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  return parts.map((n) => String(n).padStart(2, '0')).join(':')
}

/** Diarization label "SPEAKER_00" -> "Speaker 1"; other labels stay as they are. */
export function speakerLabelName(label: string): string {
  const match = /^SPEAKER_(\d+)$/.exec(label)
  return match ? `Speaker ${Number(match[1]) + 1}` : label
}

export interface SegmentSpeaker {
  name: string
  /** False for an upload whose speakers were not confirmed (UI-07). */
  confirmed: boolean
  /** True when only the anonymous label is known. */
  anonymous: boolean
}

/**
 * Who said a passage. A live meeting knows the person from their own track
 * (BR-19). An upload has a diarization label until the organizer maps it.
 */
export function segmentSpeaker(
  segment: Pick<TranscriptSegment, 'speakerUserId' | 'speakerLabel' | 'speakerConfirmed'>,
  people: UserRef[],
  source: RecordingSource,
): SegmentSpeaker {
  const person = segment.speakerUserId
    ? people.find((p) => p.id === segment.speakerUserId)
    : undefined
  if (person) {
    return {
      name: person.name,
      confirmed: source === 'LIVE' || segment.speakerConfirmed,
      anonymous: false,
    }
  }
  if (segment.speakerLabel) {
    return { name: speakerLabelName(segment.speakerLabel), confirmed: false, anonymous: true }
  }
  return { name: 'Unknown speaker', confirmed: false, anonymous: true }
}

/**
 * How to show text of a language (UI-06): Urdu reads right to left; mixed
 * text lets the browser decide from the first strong letter.
 */
export function textDirection(language: TranscriptLanguage | null): {
  dir: 'rtl' | 'ltr' | 'auto'
  lang: string | undefined
} {
  if (language === 'ur') return { dir: 'rtl', lang: 'ur' }
  if (language === 'mixed') return { dir: 'auto', lang: undefined }
  return { dir: 'ltr', lang: language === 'en' ? 'en' : undefined }
}

/** Start time of the earliest of the given passages, for "00:06:10" next to a decision. */
export function firstOffset(segmentIds: string[], segments: TranscriptSegment[]): number | null {
  const times = segments.filter((s) => segmentIds.includes(s.id)).map((s) => s.startMs)
  return times.length ? Math.min(...times) : null
}
