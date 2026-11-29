import type { Id } from './common'

export type TranscriptLanguage = 'en' | 'ur' | 'mixed'

/*
  One piece of the transcript.
  - Live meetings: every track belongs to a signed-in user, so speakerUserId
    is always set and speakerLabel is not used.
  - Uploads: diarization gives anonymous labels ("SPEAKER_00"). speakerLabel
    is set; speakerUserId is filled in after speaker mapping.
  Transcripts are never edited after creation.
*/
export interface TranscriptSegment {
  id: Id
  meetingId: Id
  startSec: number
  endSec: number
  text: string
  language: TranscriptLanguage
  speakerUserId?: Id
  speakerLabel?: string
  /** True when another speaker talks at the same time. */
  overlap: boolean
}

export interface Transcript {
  meetingId: Id
  segments: TranscriptSegment[]
}

/** Maps one diarization label to a real user (uploaded recordings only). */
export interface SpeakerMapping {
  label: string
  /** Null when the speaker is not a user of the organization. */
  userId: Id | null
  /** The reviewer could not tell who this speaker is. */
  markUnknown: boolean
}

export interface SpeakerMappingRequest {
  mappings: SpeakerMapping[]
}
