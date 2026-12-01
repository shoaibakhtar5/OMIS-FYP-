import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** EP-37: the signed-in user's notifications with the unread count (Extended). */
export function listNotifications() {
  return callEndpoint(ENDPOINTS.listNotifications)
}

export function markNotificationRead(id: string) {
  return callEndpoint(ENDPOINTS.markNotificationRead, { params: { id } })
}

export function markAllNotificationsRead() {
  return callEndpoint(ENDPOINTS.markAllNotificationsRead)
}

/** Tells the header bell to count again after notifications were read. */
export const NOTIFICATIONS_CHANGED = 'omis:notifications-changed'

export function announceNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
}
