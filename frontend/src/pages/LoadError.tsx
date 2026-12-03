import { ApiRequestError, isForbidden } from '../api/errors'
import Notice from '../components/Notice/Notice'
import ErrorPage from './ErrorPage'

interface LoadErrorProps {
  /** Why the page's main record did not load. */
  error: unknown
  /** Shown when the error has no message of its own (e.g. no connection). */
  fallback: string
}

/**
 * What a page shows when its main record fails to load. A 403 becomes a clear
 * "No access" page instead of the server's text; other errors keep their
 * message. The server decides access; this only explains it (BR-07, FR-RB).
 */
export default function LoadError({ error, fallback }: LoadErrorProps) {
  if (isForbidden(error)) {
    return (
      <ErrorPage
        inline
        code="403"
        title="No access"
        message="You are not allowed to see this. It belongs to a meeting you did not take part in, or your role does not have access."
      />
    )
  }
  return (
    <Notice tone="danger">{error instanceof ApiRequestError ? error.message : fallback}</Notice>
  )
}
