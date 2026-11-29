/*
  Shared building blocks of the API contract.
  These types are the single source of truth for request and response
  shapes; backend/openapi.yaml must describe exactly the same fields.
  Paths and rules follow SRS v1.1, Appendix F (all under /api/v1).
*/

/** Every id is a string (UUID on the server). */
export type Id = string

/** ISO 8601 date-time string in UTC, e.g. "2026-11-24T05:00:00Z" (CI-05). */
export type ISODate = string

/** A calendar date without time, "YYYY-MM-DD" (task due dates). */
export type DateOnly = string

/** A person as shown in lists: enough to print a name and an avatar. */
export interface UserRef {
  id: Id
  name: string
}

/** A page of results. `page` starts at 1. */
export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

/** Query parameters accepted by every paginated list endpoint (UI-11). */
export interface PageQuery {
  page?: number
  pageSize?: number
}

/**
 * Body of every error response (4xx and 5xx), CI-04.
 * `code` is a stable value such as "FORBIDDEN" or "INVALID_TRANSITION";
 * `message` is plain language that is safe to show (UI-02); `details`
 * carries extra data for some codes, e.g. `lockedUntil` for ACCOUNT_LOCKED.
 */
export interface ApiError {
  code: string
  message: string
  details?: Record<string, unknown>
}
