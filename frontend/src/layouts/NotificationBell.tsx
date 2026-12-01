import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { listNotifications, NOTIFICATIONS_CHANGED } from '../api/notifications'
import styles from './AppLayout.module.css'
import { Icon } from './icons'

/** How often the bell counts unread notifications again. */
const RECOUNT_MS = 60_000

/**
 * Bell with the unread count in the header (SC-14, UI-01, Extended). It
 * counts again on every page change, every minute, and when a page says
 * notifications were read.
 */
export default function NotificationBell() {
  const { pathname } = useLocation()
  const [unread, setUnread] = useState(0)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const recount = () => setVersion((v) => v + 1)
    window.addEventListener(NOTIFICATIONS_CHANGED, recount)
    const timer = setInterval(recount, RECOUNT_MS)
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED, recount)
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    let active = true
    listNotifications()
      .then((list) => {
        if (active) setUnread(list.unreadCount)
      })
      .catch(() => undefined) // the bell stays plain when the count is unavailable
    return () => {
      active = false
    }
  }, [pathname, version])

  return (
    <Link
      to="/notifications"
      className={styles.iconButton}
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
    >
      <Icon name="bell" />
      {unread > 0 && (
        <span className={styles.bellCount} aria-hidden="true">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  )
}
