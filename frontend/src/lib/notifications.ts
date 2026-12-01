import type { Notification } from '../types'

/** Where opening a notification goes (SC-14). Null when there is no target. */
export function notificationTarget(notification: Notification): string | null {
  switch (notification.type) {
    case 'TASK_APPROVED':
      return '/tasks/mine'
    case 'REVIEW_WAITING':
      return '/tasks/review'
    case 'MEETING_SCHEDULED':
    case 'MEETING_CHANGED':
    case 'MEETING_CANCELLED':
    case 'PROCESSING_FINISHED':
      return notification.meetingId ? `/meetings/${notification.meetingId}` : '/meetings'
  }
}

/** Newest first, as SC-14 asks. */
export function newestFirst(items: Notification[]): Notification[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
