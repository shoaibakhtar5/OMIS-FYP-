import type { Id, ISODate } from './common'

/** Events that create a notification (FR-NT-01, Extended). */
export type NotificationType =
  | 'TASK_APPROVED'
  | 'MEETING_SCHEDULED'
  | 'MEETING_CHANGED'
  | 'MEETING_CANCELLED'
  | 'PROCESSING_FINISHED'
  | 'REVIEW_WAITING'

/** Short, generic text only; never meeting content (FR-NT-04). */
export interface Notification {
  id: Id
  type: NotificationType
  message: string
  /** Where clicking the notification goes. */
  meetingId: Id | null
  readAt: ISODate | null
  createdAt: ISODate
}

export interface NotificationList {
  items: Notification[]
  unreadCount: number
}
