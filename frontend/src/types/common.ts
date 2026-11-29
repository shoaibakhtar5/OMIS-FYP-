/*
  Shared building blocks of the API contract.
  These types are the single source of truth for request and response
  shapes; backend/openapi.yaml must describe exactly the same fields.
*/

/** Every id is a string (UUID on the server). */
export type Id = string

/** ISO 8601 date-time string, e.g. "2026-11-24T10:00:00+05:00". */
export type ISODate = string

/** A page of results. `page` starts at 1. */
export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

/** Query parameters accepted by every paginated list endpoint. */
export interface PageQuery {
  page?: number
  pageSize?: number
}

/**
 * Body of every error response (4xx and 5xx).
 * `code` is a stable value such as "FORBIDDEN" or "INVALID_TRANSITION";
 * `message` is safe to show to the user.
 */
export interface ApiError {
  code: string
  message: string
}
