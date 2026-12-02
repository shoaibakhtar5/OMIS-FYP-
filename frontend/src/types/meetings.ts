import type { Id, ISODate, PageQuery, UserRef } from './common'
import type { TranscriptLanguage } from './transcript'

/*
  Two separate statuses (SDS DD-12):
  - MeetingStatus is the meeting's own life cycle.
  - ProcessingStatus belongs to the recording (SRS Figure 3, FR-MM-11):
    Live:   RECORDED -> QUEUED -> TRANSCRIBING -> ANALYZING -> READY
    Upload: UPLOADED -> QUEUED -> TRANSCRIBING -> DIARIZING
            -> AWAITING_SPEAKER_MAPPING -> ANALYZING -> READY
    Any stage can end in FAILED; the organizer can retry.
*/
export type MeetingStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'ENDED' | 'CANCELLED'

export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  ENDED: 'Ended',
  CANCELLED: 'Cancelled',
}

export type RecordingSource = 'LIVE' | 'UPLOAD'

export type ProcessingStatus =
  | 'UPLOADED'
  | 'RECORDED'
  | 'QUEUED'
  | 'TRANSCRIBING'
  | 'DIARIZING'
  | 'AWAITING_SPEAKER_MAPPING'
  | 'ANALYZING'
  | 'READY'
  | 'FAILED'

export const PROCESSING_STATUS_LABELS: Record<ProcessingStatus, string> = {
  UPLOADED: 'Uploaded',
  RECORDED: 'Recorded',
  QUEUED: 'Queued',
  TRANSCRIBING: 'Transcribing',
  DIARIZING: 'Diarizing',
  AWAITING_SPEAKER_MAPPING: 'Awaiting speaker mapping',
  ANALYZING: 'Analyzing',
  READY: 'Ready',
  FAILED: 'Failed',
}

/** The part of a recording shown with every meeting. */
export interface RecordingSummary {
  id: Id
  source: RecordingSource
  status: ProcessingStatus
  /** Stage that failed, e.g. "transcribe", when status is FAILED. */
  failedStage: string | null
}

export interface Meeting {
  id: Id
  orgId: Id
  title: string
  agenda: string
  scheduledStart: ISODate
  expectedMinutes: number
  /** Primary language, used by transcription (FR-SP-03). */
  language: TranscriptLanguage
  status: MeetingStatus
  /** Exactly one organizer, the user who scheduled it (BR-12). */
  organizer: UserRef
  /** Invited users, organizer included. Only they can join (BR-17). */
  participants: UserRef[]
  /** Link to the device check page of the meeting room. */
  joinLink: string
  startedAt: ISODate | null
  endedAt: ISODate | null
  /** Null until the meeting is recorded (live) or a file is uploaded. */
  recording: RecordingSummary | null
  createdAt: ISODate
}

export interface MeetingQuery extends PageQuery {
  status?: MeetingStatus
  /** Text search in the title. */
  q?: string
  /** Meetings starting at or after / before these times. */
  from?: ISODate
  to?: ISODate
}

/** UC-07. The date must be in the future; at least one participant besides the organizer. */
export interface ScheduleMeetingRequest {
  title: string
  agenda?: string
  scheduledStart: ISODate
  expectedMinutes: number
  language: TranscriptLanguage
  participantIds: Id[]
}

/**
 * UC-08. Before the meeting starts every field can change. Once it has
 * started or has a recording only title and agenda can, plus the
 * participants of an uploaded recording (FR-MM-02).
 */
export type UpdateMeetingRequest = Partial<ScheduleMeetingRequest>

/** Formats and limits of uploaded recordings (FR-MM-07). */
export const RECORDING_FORMATS = ['mp3', 'wav', 'm4a', 'ogg', 'webm'] as const
export type RecordingFormat = (typeof RECORDING_FORMATS)[number]
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024
export const MAX_RECORDING_SECONDS = 3 * 60 * 60

/** Most people in a live meeting at the same time (FR-MM-24, TBC). */
export const MAX_LIVE_PARTICIPANTS = 10

export interface Recording {
  id: Id
  meetingId: Id
  source: RecordingSource
  status: ProcessingStatus
  failedStage: string | null
  errorMessage: string | null
  /** Uploads only. */
  originalName: string | null
  format: RecordingFormat | null
  sizeBytes: number | null
  durationSeconds: number | null
  /** Organizer's consent confirmation for an upload (BR-05). */
  consentConfirmedAt: ISODate | null
  /** A track or the upload is incomplete. */
  incomplete: boolean
  /** The files were deleted; transcript, analysis and tasks are kept. */
  fileDeleted: boolean
  createdAt: ISODate
}

/**
 * EP-17: upload the recording of a meeting held outside OMIS (UC-10). This
 * creates the meeting record itself (already ended, source UPLOAD) and the
 * upload session; the file then follows in chunks. Meetings scheduled in
 * OMIS are held live and recorded there, so they are not uploaded.
 * Consent must be confirmed first (BR-05).
 */
export interface CreateUploadRequest {
  title: string
  /** When the meeting took place; not in the future. */
  heldAt: ISODate
  language: TranscriptLanguage
  /** Who took part, for speaker mapping; the uploader is added as organizer. */
  participantIds: Id[]
  agenda?: string
  fileName: string
  sizeBytes: number
  format: RecordingFormat
  /** Must be true. */
  consentConfirmed: boolean
}

/** The file is sent in numbered chunks of `chunkSizeBytes` (SDS DD-10). */
export interface UploadSession {
  /** The meeting record created for this recording. */
  meetingId: Id
  recordingId: Id
  chunkSizeBytes: number
  totalChunks: number
}

/** EP-20, polled every few seconds while a status page is open (CI-07). */
export interface RecordingStatusResponse {
  recordingId: Id
  meetingId: Id
  source: RecordingSource
  status: ProcessingStatus
  failedStage: string | null
  errorMessage: string | null
  updatedAt: ISODate
}

/** EP-23: time-limited link to play a recording (NFR-SEC-08). */
export interface PlaybackUrl {
  url: string
  expiresAt: ISODate
}

/** EP-38: the host acknowledges the recording notice before starting. */
export interface StartMeetingRequest {
  noticeAcknowledged: boolean
}

/** EP-39: an invited participant asks for a join token. */
export interface JoinTokenRequest {
  noticeAcknowledged: boolean
  /** Enter without a microphone: no track is recorded (UC-23 4.c). */
  listener?: boolean
}

/** Short-lived token for one participant and one meeting (NFR-SEC-16). */
export interface JoinToken {
  token: string
  /** Address of the RTC server (secure WebSocket). */
  serverUrl: string
  expiresAt: ISODate
  listener: boolean
}

export interface RoomParticipant {
  user: UserRef
  muted: boolean
  speaking: boolean
  listener: boolean
  joinedAt: ISODate
}

/** EP-41: who is in the room now (UI-12). */
export interface RoomState {
  meetingId: Id
  status: MeetingStatus
  startedAt: ISODate | null
  participants: RoomParticipant[]
  maxParticipants: number
}
