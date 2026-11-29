import type { ReactNode } from 'react'
import styles from './Notice.module.css'

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger'

interface NoticeProps {
  tone?: NoticeTone
  children: ReactNode
}

/**
 * Colored message box, e.g. a login error or a retention warning.
 * Danger notices are announced right away to screen readers.
 */
export default function Notice({ tone = 'info', children }: NoticeProps) {
  return (
    <div
      className={`${styles.notice} ${styles[tone]}`}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      {children}
    </div>
  )
}
