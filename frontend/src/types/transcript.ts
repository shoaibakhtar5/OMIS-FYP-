import type { Id } from './common'

export type TranscriptLanguage = 'en' | 'ur' | 'mixed'

export const LANGUAGE_LABELS: Record<TranscriptLanguage, string> = {
  en: 'English',
  ur: 'Urdu',
  mixed: 'Mixed',
}

/** Choices for the language selectors (schedule form and organization settings). */
export const LANGUAGE_OPTIONS: { value: TranscriptLanguage; label: string; lang?: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'ur', label: 'اردو', lang: 'ur' },
  { value: 'mixed', label: 'Mixed' },
]

/*
  One passage of the transcript (table transcript_segments).
  - Live meetings: every track belongs to a signed-in user, so
    speakerUserId is set and speakerLabel is null (BR-19).
  - Uploads: diarization gives anonymous labels ("SPEAKER_00"); after
    speaker mapping speakerUserId is filled in. speakerConfirmed is false
    when the mapping was skipped (UI-07).
  Transcript text is never edited (BR-13).
*/
export interface TranscriptSegment {
  id: Id
  meetingId: Id
  /** Order within the meeting. */
  seq: number
  startMs: number
  endMs: number
  text: string
  /** Detected language of this passage, for right-to-left display (UI-06). */
  language: TranscriptLanguage | null
  speakerUserId: Id | null
  speakerLabel: string | null
  speakerConfirmed: boolean
  confidence: number | null
  /** The model reported low confidence (FR-SP-10). */
  lowConfidence: boolean
  /** Another speaker talks at the same time (FR-SP-14). */
  isOverlap: boolean
}

/** EP-25: one diarization label of an uploaded recording, for the mapping screen. */
export interface SpeakerSummary {
  label: string
  speechSeconds: number
  /** Passages that can be played as samples. */
  sampleSegmentIds: Id[]
  userId: Id | null
  confirmed: boolean
}

/** Matches one label to a participant; null means Unknown (not a participant). */
export interface SpeakerMapping {
  label: string
  userId: Id | null
}

/** EP-25 PUT: confirm the mapping, or skip it (labels stay unconfirmed). */
export interface SpeakerMappingRequest {
  mappings: SpeakerMapping[]
  skip?: boolean
}
