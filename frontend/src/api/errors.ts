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
