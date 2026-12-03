import { Link } from 'react-router'
import styles from './pages.module.css'

interface ErrorPageProps {
  code: string
  title: string
  message: string
  /** Inside the app layout: no full-screen background. */
  inline?: boolean
}

/** Used for "not found" and "no access" screens. */
export default function ErrorPage({ code, title, message, inline = false }: ErrorPageProps) {
  return (
    <div className={inline ? styles.inlineError : styles.centered}>
      <div className={styles.errorBox}>
        <span className={styles.errorCode}>{code}</span>
        <h1>{title}</h1>
        <p className={styles.muted}>{message}</p>
        <Link to="/">Go to your home page</Link>
      </div>
    </div>
  )
}
