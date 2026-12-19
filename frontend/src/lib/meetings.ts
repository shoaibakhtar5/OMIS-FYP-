import type { BadgeTone } from '../components/Badge/Badge'
import {
  MEETING_STATUS_LABELS,
  PROCESSING_STATUS_LABELS,
  type Meeting,
  type MeetingStatus,
  type ProcessingStatus,
} from '../types'

/*
  How a meeting is shown in lists (SC-04). The wireframes use two columns,
  matching the two statuses of SDS DD-12:
  - Meeting: the meeting's own life cycle.
  - Processing: where the recording's transcript and analysis are.
*/

const MEETING_TONE: Record<MeetingStatus, BadgeTone> = {
  SCHEDULED: 'neutral',
  IN_PROGRESS: 'danger',
  ENDED: 'neutral',
  CANCELLED: 'neutral',
}

export function meetingBadge(status: MeetingStatus): { label: string; tone: BadgeTone } {
  return { label: MEETING_STATUS_LABELS[status], tone: MEETING_TONE[status] }
}

const PROCESSING_TONE: Record<ProcessingStatus, BadgeTone> = {
  UPLOADED: 'info',
  RECORDED: 'info',
  QUEUED: 'info',
  TRANSCRIBING: 'info',
  DIARIZING: 'info',
  AWAITING_SPEAKER_MAPPING: 'warning',
  ANALYZING: 'info',
  READY: 'success',
  FAILED: 'danger',
}

/** The Processing column. `badge: false` means plain muted text. */
export function processingLabel(meeting: Pick<Meeting, 'status' | 'recording'>): {
  label: string
  tone: BadgeTone
  badge: boolean
} {
  if (meeting.recording) {
    const status = meeting.recording.status
    return { label: PROCESSING_STATUS_LABELS[status], tone: PROCESSING_TONE[status], badge: true }
  }
  switch (meeting.status) {
    case 'IN_PROGRESS':
      return { label: 'Recording', tone: 'neutral', badge: false }
    case 'CANCELLED':
      return { label: 'None', tone: 'neutral', badge: false }
    case 'ENDED':
      return { label: 'No recording', tone: 'neutral', badge: false }
    case 'SCHEDULED':
      return { label: 'Not started', tone: 'neutral', badge: false }
  }
}

const KARACHI = 'Asia/Karachi'

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: KARACHI,
})

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: KARACHI,
})

/** "Wed 12 Nov · 10:00" in Pakistan time (UI-08), as in the wireframes. */
export function formatMeetingDate(iso: string): string {
  const date = new Date(iso)
  return `${dayFormat.format(date).replace(',', '')} · ${timeFormat.format(date)}`
}

export function formatTime(iso: string): string {
  return timeFormat.format(new Date(iso))
}

/** "2026-11-24" for a date-time, in Pakistan time (used to group by day). */
export function dayKey(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: KARACHI,
  }).format(new Date(iso))
}

/** "2026-11" for a date-time, in Pakistan time (used by the month filter). */
export function monthKey(iso: string | Date): string {
  return dayKey(iso).slice(0, 7)
}

/** Moves a "YYYY-MM" month by a number of months. */
export function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, m - 1 + by, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Whether the user is the organizer, or at least invited. */
export function relationTo(meeting: Pick<Meeting, 'organizer' | 'participants'>, userId: string) {
  return {
    isOrganizer: meeting.organizer.id === userId,
    isInvited: meeting.organizer.id === userId || meeting.participants.some((p) => p.id === userId),
  }
}

/*
  The organization's time zone is Asia/Karachi (UI-08), which is UTC+5 all
  year (no daylight saving). Form fields hold Pakistan date and time; the
  API exchanges UTC (CI-05).
*/
const KARACHI_OFFSET = '+05:00'

/** "2026-12-02" + "14:00" in Pakistan time -> "2026-12-02T09:00:00.000Z". */
export function karachiToIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00${KARACHI_OFFSET}`).toISOString()
}

/**
 * The start and end of a "YYYY-MM" month in Pakistan time, as the from/to
 * filter of the meeting list (EP-14). The end is the first moment of the
 * next month.
 */
export function monthRange(month: string): { from: string; to: string } {
  return {
    from: karachiToIso(`${month}-01`, '00:00'),
    to: karachiToIso(`${shiftMonth(month, 1)}-01`, '00:00'),
  }
}

/** The Pakistan date and time of a UTC date-time, for form fields. */
export function isoToKarachi(iso: string): { date: string; time: string } {
  return { date: dayKey(iso), time: formatTime(iso) }
}

/**
 * Whether the user may cancel the meeting, and if not, why (UC-08, FR-MM-02).
 * Only the organizer, and only before the meeting has started or has a
 * recording. The server checks the same rule; this explains it up front.
 */
export function cancelRule(
  meeting: Pick<Meeting, 'status' | 'organizer' | 'recording'>,
  userId: string,
): { allowed: true } | { allowed: false; reason: string } {
  if (meeting.organizer.id !== userId) {
    return { allowed: false, reason: 'Only the organizer can cancel this meeting.' }
  }
  if (meeting.status === 'CANCELLED') {
    return { allowed: false, reason: 'This meeting is already cancelled.' }
  }
  if (meeting.status === 'IN_PROGRESS') {
    return {
      allowed: false,
      reason: 'This meeting is live. End it from the meeting room instead of cancelling it.',
    }
  }
  if (meeting.status === 'ENDED' || meeting.recording) {
    return {
      allowed: false,
      reason:
        'This meeting has already taken place, so it cannot be cancelled. You can still edit its title and agenda.',
    }
  }
  return { allowed: true }
}

/**
 * Shown when the organization has not written its own recording notice. It says
 * where the meeting data is processed while the temporary model host is used
 * (docs/ISSUES.md #28, NFR-SEC-12).
 */
export const DEFAULT_RECORDING_NOTICE =
  'Your audio is recorded on a track of its own and transcribed after the meeting. Video is not recorded. ' +
  'For now, the audio and the transcript are processed on an external cloud computing service.'

/** The recording notice from the organization settings (BR-05, UC-06). */
export function recordingNoticeText(user: { consentText?: string | null } | null): string {
  return user?.consentText?.trim() || DEFAULT_RECORDING_NOTICE
}
