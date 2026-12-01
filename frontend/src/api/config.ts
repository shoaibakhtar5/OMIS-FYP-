/** Backend base URL including the version, e.g. http://localhost:8000/api/v1 (CI-02). */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1'

/**
 * Mock mode is on unless VITE_USE_MOCKS is exactly "false".
 * That way the app works out of the box before the backend exists.
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

/**
 * Endpoint groups the backend already serves, as path prefixes.
 * With VITE_USE_MOCKS=false only these go to the real server; every other
 * group stays on the mock until Member B builds it. Add a prefix here when
 * a backend work package is merged.
 * - B-01: auth, users, organization settings and audit log (EP-01 to EP-13)
 */
export const REAL_ENDPOINT_GROUPS = ['/auth/', '/users', '/organization/', '/audit-events']

/** True when a request to this path is answered by the mock backend. */
export function isMocked(path: string, useMocks: boolean = USE_MOCKS): boolean {
  if (useMocks) return true
  return !REAL_ENDPOINT_GROUPS.some((prefix) => path.startsWith(prefix))
}
