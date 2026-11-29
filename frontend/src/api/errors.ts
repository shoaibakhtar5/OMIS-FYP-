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
