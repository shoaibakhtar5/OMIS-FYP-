import type { Id, ISODate } from './common'
import type { TranscriptLanguage } from './transcript'

/** How the audio got into OMIS. The two paths are processed differently. */
export type MeetingSource = 'LIVE' | 'UPLOAD'

/*
  Meeting status.
  Live:   SCHEDULED -> LIVE -> RECORDED -> TRANSCRIBING -> ANALYZING -> COMPLETED
  Upload: UPLOADED -> TRANSCRIBING -> DIARIZING -> AWAITING_SPEAKER_MAPPING
          -> ANALYZING -> COMPLETED
  Live meetings skip DIARIZING and AWAITING_SPEAKER_MAPPING because each
  participant has their own audio track. Any processing step can end in
  FAILED; a scheduled meeting can be CANCELLED.
*/
export type MeetingStatus =
  | 'SCHEDULED'
  | 'LIVE'
  | 'RECORDED'
  | 'UPLOADED'
  | 'TRANSCRIBING'
  | 'DIARIZING'
  | 'AWAITING_SPEAKER_MAPPING'
  | 'ANALYZING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'

export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  SCHEDULED: 'Scheduled',
  LIVE: 'Live',
  RECORDED: 'Recorded',
  UPLOADED: 'Uploaded',
  TRANSCRIBING: 'Transcribing',
  DIARIZING: 'Diarizing',
  AWAITING_SPEAKER_MAPPING: 'Awaiting speaker mapping',
  ANALYZING: 'Analyzing',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
}

export interface Meeting {
  id: Id
  orgId: Id
  title: string
  agenda: string
  scheduledStart: ISODate
  scheduledEnd: ISODate
  organizerId: Id
  source: MeetingSource
  status: MeetingStatus
  /** Main spoken language, a hint for transcription. */
  language: TranscriptLanguage
  /** Link to the device check page. Null for uploaded recordings. */
  joinLink: string | null
  /** Invited users. Only they can join a live meeting. */
  participantIds: Id[]
  createdAt: ISODate
}

/**
 * Creates a meeting. For an uploaded recording use source "UPLOAD", then
 * send the file to POST /meetings/{id}/upload.
 */
export interface ScheduleMeetingRequest {
  title: string
  agenda: string
  scheduledStart: ISODate
  scheduledEnd: ISODate
  source: MeetingSource
  language: TranscriptLanguage
  /** Invited users. The organizer is added automatically. */
  participantIds: Id[]
}

/** Only scheduled meetings can be edited. */
export type UpdateMeetingRequest = Partial<Omit<ScheduleMeetingRequest, 'source'>>

/** Someone who joined a live meeting, with their own recorded track. */
export interface Participant {
  userId: Id
  joinedAt: ISODate | null
  leftAt: ISODate | null
  /** Recorded audio track of this participant (live meetings only). */
  trackFile: string | null
}

export interface Recording {
  id: Id
  meetingId: Id
  source: MeetingSource
  /** One file per participant for live meetings, one mixed file for uploads. */
  files: string[]
  durationSec: number
  /** The uploader confirmed that everyone agreed to be recorded. */
  consentConfirmed: boolean
}

/** Fields of the multipart form sent to POST /meetings/{id}/upload. */
export interface UploadRecordingRequest {
  file: File
  /** Must be true; the server rejects the upload otherwise. */
  consentConfirmed: boolean
}

/** Returned by POST /meetings/{id}/join: a short-lived token for the live room. */
export interface JoinMeetingResponse {
  token: string
  /** Address of the live media server. */
  serverUrl: string
  expiresAt: ISODate
}

/** Returned by GET /meetings/{id}/status, polled while a meeting is processed. */
export interface MeetingStatusResponse {
  meetingId: Id
  status: MeetingStatus
  /** Set when status is FAILED. */
  error: string | null
  updatedAt: ISODate
}

/** One hit from GET /search (Extended scope). */
export interface SearchResult {
  type: 'MEETING' | 'TASK'
  id: Id
  meetingId: Id
  title: string
  /** Short text around the match. */
  snippet: string
}
