import type { Meeting } from '../../types'

/** Where clicking a meeting goes: the device check while it is live, else its record. */
export function meetingLink(meeting: Pick<Meeting, 'id' | 'status'>): string {
  return meeting.status === 'IN_PROGRESS'
    ? `/meetings/${meeting.id}/join`
    : `/meetings/${meeting.id}`
}
