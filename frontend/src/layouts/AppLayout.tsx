import { useEffect, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router'
import type { Role } from '../types'
import styles from './AppLayout.module.css'
import Sidebar from './Sidebar'
import TopBar from './TopBar'

interface AppLayoutProps {
  userName: string
  organizationName?: string
  role: Role
  onLogout?: () => void
  topBarExtra?: ReactNode
}

/**
 * Frame for every signed-in page: sidebar on the left, top bar above,
 * and the current page (<Outlet />) in the main area.
 * On small screens the sidebar slides in from the menu button.
 */
export default function AppLayout({
  userName,
  organizationName,
  role,
  onLogout,
  topBarExtra,
}: AppLayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  // Escape closes the slide-in menu on small screens.
  useEffect(() => {
    if (!menuOpen) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [menuOpen])

  return (
    <div className={styles.shell}>
      {/* First stop for keyboard users: jump past the menu to the page. */}
      <a href="#main-content" className={styles.skipLink}>
        Skip to main content
      </a>
      <Sidebar role={role} open={menuOpen} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && (
        <div className={styles.backdrop} aria-hidden="true" onClick={() => setMenuOpen(false)} />
      )}

      <div className={styles.main}>
        <TopBar
          userName={userName}
          organizationName={organizationName}
          role={role}
          onMenuClick={() => setMenuOpen(true)}
          onLogout={onLogout}
          extra={topBarExtra}
        />
        <main id="main-content" tabIndex={-1} className={styles.content}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
