import type { ISODate, Meeting, Task } from '../types'

/*
  How the mock backend stores data internally, like database rows.
  The API answers are built from these (names and recordings are joined in
  by the handlers), the same way the real server joins tables.
*/

/** Row of table meetings (SDS 3.5.2). */
export interface MeetingRecord extends Omit<
  Meeting,
  'organizer' | 'participants' | 'recording' | 'joinLink'
> {
  organizerId: string
  participantIds: string[]
}

/** Row of table meeting_participants for live meetings (FR-MM-23). */
export interface AttendanceRecord {
  meetingId: string
  userId: string
  noticeAckAt: ISODate | null
  firstJoinedAt: ISODate | null
  /** Null while the person is still in the room. */
  lastLeftAt: ISODate | null
  muted: boolean
  listener: boolean
}

/** Row of table tasks; meeting title and owner name are joined in. */
export type TaskRecord = Omit<Task, 'meetingTitle' | 'ownerName'>
