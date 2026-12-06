/**
 * Error thrown for any failed API call, real or mocked. Carries the HTTP
 * status plus the `code`, `message` and optional `details` of the error body.
 */
export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown> | undefined

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/**
 * True for a used or expired password link (UC-03 4.a). The contract code is
 * LINK_INVALID; the B-01 server sends INVALID_TOKEN, so both are accepted
 * until openapi.yaml settles on one.
 */
export function isInvalidLink(error: unknown): boolean {
  return error instanceof ApiRequestError && ['LINK_INVALID', 'INVALID_TOKEN'].includes(error.code)
}

/**
 * The server answers 422 when an id in the path is not a valid UUID. For
 * the user that is the same as an unknown record, so it becomes a 404 with
 * a plain message instead of the technical validation text (UI-02).
 */
export function malformedIdAsNotFound(error: unknown, message: string): unknown {
  if (error instanceof ApiRequestError && error.status === 422) {
    return new ApiRequestError(404, 'NOT_FOUND', message)
  }
  return error
}

/**
 * The server refuses every request of a user whose organization the Super
 * Admin suspended (403 ORGANIZATION_SUSPENDED, docs/ISSUES.md #23).
 */
export function isSuspended(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'ORGANIZATION_SUSPENDED'
}

/**
 * A 403 that means "your role or account may not see this". The suspended
 * organization case is left out: it signs the user out instead.
 */
export function isForbidden(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 403 && !isSuspended(error)
}

/** Status used for a request that never reached the server (no connection, CORS, server down). */
export const NETWORK_ERROR_STATUS = 0

/** True when asking again later may work: no connection, or a server fault (5xx). */
export function isTemporary(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.status === NETWORK_ERROR_STATUS || error.status >= 500)
  )
}

/** The fields named in a 422 VALIDATION_ERROR, e.g. ["title", "dueDate"]. */
function invalidFields(error: ApiRequestError): string[] {
  const errors = error.details?.errors
  if (!Array.isArray(errors)) return []
  return errors
    .map((item) => (item as { field?: unknown }).field)
    .filter((field): field is string => typeof field === 'string')
}

/**
 * The one place that turns a failed request into a message for the user.
 * `fallback` says what failed in the words of the screen, e.g. "Could not save
 * the settings."; it is used when the server gives no message of its own.
 * - No connection: ask the user to check it.
 * - 401: the session ended (a wrong password is handled on the login page).
 * - 403: the server's reason, or a plain "not allowed".
 * - 404: the server's reason, or "not found, may have been deleted".
 * - 409: the server's reason (the record is in the wrong state), or "changed meanwhile".
 * - 422: the fields to check, or the server's reason.
 * - 5xx: a server problem; the server's text is never shown.
 */
export function userMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiRequestError)) return fallback
  // The server wrote the message itself (not just "HTTP_404 Not Found").
  const own = !error.code.startsWith('HTTP_') && error.message ? error.message : ''
  const status = error.status
  if (status === NETWORK_ERROR_STATUS) {
    return 'Could not reach the OMIS server. Check your connection and try again.'
  }
  if (status === 401) return 'Your session has ended. Log in again.'
  if (status === 403) return own || 'You are not allowed to do this.'
  if (status === 404) return own || 'This was not found. It may have been deleted.'
  if (status === 409)
    return own || 'This was changed in the meantime. Reload the page and try again.'
  if (status === 422) {
    const fields = invalidFields(error)
    if (fields.length) return `Check these fields and try again: ${fields.join(', ')}.`
    return own || fallback
  }
  if (status >= 500) return 'The OMIS server had a problem. Try again in a minute.'
  return own || fallback
}
