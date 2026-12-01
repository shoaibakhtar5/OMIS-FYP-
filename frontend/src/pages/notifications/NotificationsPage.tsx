import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  announceNotificationsChanged,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/notifications'
import Button from '../../components/Button/Button'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { formatMeetingDate } from '../../lib/meetings'
import { newestFirst, notificationTarget } from '../../lib/notifications'
import type { Notification } from '../../types'
import styles from './notifications.module.css'

/** SC-14 Notification centre (Extended): newest first, open to go to the target. */
export default function NotificationsPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const list = useAsync(listNotifications)
  const [marking, setMarking] = useState(false)

  const open = useCallback(
    async (notification: Notification) => {
      // Opening marks it read; a failed mark must not stop the navigation.
      if (!notification.readAt) {
        await markNotificationRead(notification.id).catch(() => undefined)
        announceNotificationsChanged()
      }
      const target = notificationTarget(notification)
      if (target) navigate(target)
      else list.reload()
    },
    [navigate, list],
  )

  async function markAll() {
    setMarking(true)
    try {
      await markAllNotificationsRead()
      announceNotificationsChanged()
      list.reload()
    } catch {
      showToast('Could not mark the notifications as read. Try again.', 'danger')
    } finally {
      setMarking(false)
    }
  }

  const unread = list.data?.unreadCount ?? 0
  let body
  if (list.error) {
    body = (
      <Notice tone="danger">
        Could not load the notifications.{' '}
        <Button variant="ghost" size="sm" onClick={list.reload}>
          Try again
        </Button>
      </Notice>
    )
  } else if (!list.data) {
    body = (
      <p className={styles.muted} role="status">
        Loading notifications…
      </p>
    )
  } else if (list.data.items.length === 0) {
    body = <p className={styles.muted}>No notifications yet.</p>
  } else {
    body = (
      <ul className={styles.list} aria-label="Notifications, newest first">
        {newestFirst(list.data.items).map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className={n.readAt ? styles.item : `${styles.item} ${styles.unread}`}
              onClick={() => void open(n)}
            >
              <span className={styles.dot} aria-hidden="true" />
              <span className={styles.text}>
                <span className={styles.message}>{n.message}</span>
                <span className={styles.when}>{formatMeetingDate(n.createdAt)}</span>
              </span>
              {!n.readAt && <span className="visually-hidden">(unread)</span>}
            </button>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow="Extended"
        title="Notifications"
        actions={
          <Button
            variant="secondary"
            onClick={() => void markAll()}
            disabled={unread === 0}
            loading={marking}
          >
            Mark all as read
          </Button>
        }
      />
      <p className={styles.muted} aria-live="polite">
        {list.data ? `${unread} unread` : ''}
      </p>
      {body}
    </div>
  )
}
