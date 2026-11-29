import { NavLink } from 'react-router'
import Logo from '../components/Logo/Logo'
import type { Role } from '../types'
import styles from './AppLayout.module.css'
import { Icon } from './icons'
import { navForRole } from './navigation'

interface SidebarProps {
  role: Role
  open: boolean
  onNavigate: () => void
}

export default function Sidebar({ role, open, onNavigate }: SidebarProps) {
  const sections = navForRole(role)

  return (
    <aside className={`${styles.sidebar} ${open ? styles.sidebarOpen : ''}`}>
      <div className={styles.brand}>
        <Logo />
        <span className={styles.brandText}>
          <strong>OMIS</strong>
          <small>Meeting Intelligence</small>
        </span>
      </div>

      <nav aria-label="Main" className={styles.nav}>
        {sections.map((section) => (
          <div key={section.title ?? 'main'} className={styles.navSection}>
            {section.title && <p className={styles.navTitle}>{section.title}</p>}
            <ul>
              {section.items.map((item) => (
                <li key={item.path}>
                  <NavLink
                    to={item.path}
                    end
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `${styles.navLink} ${isActive ? styles.navLinkActive : ''}`
                    }
                  >
                    <Icon name={item.icon} />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  )
}
