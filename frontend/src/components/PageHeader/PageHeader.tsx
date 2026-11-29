import type { ReactNode } from 'react'
import styles from './PageHeader.module.css'

interface PageHeaderProps {
  /** Small uppercase line above the title, e.g. the role or a date. */
  eyebrow?: string
  title: string
  /** Buttons on the right, e.g. "Add user". */
  actions?: ReactNode
}

/** Title block at the top of every app screen, as in the wireframes. */
export default function PageHeader({ eyebrow, title, actions }: PageHeaderProps) {
  return (
    <header className={styles.header}>
      <div>
        {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
        <h1 className={styles.title}>{title}</h1>
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  )
}
