/**
 * Error thrown for any failed API call, real or mocked.
 * Carries the HTTP status plus the `code` and `message` of the ApiError body.
 */
export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
  }
}
