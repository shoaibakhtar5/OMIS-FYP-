import { ENDPOINTS, matchEndpoint } from './endpoints'

/** Backend base URL including the version, e.g. http://localhost:8000/api/v1 (CI-02). */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1'

/**
 * Mock mode is on unless VITE_USE_MOCKS is exactly "false".
 * That way the app works out of the box before the backend exists.
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

/**
 * Endpoints the backend already serves, by SDS Appendix F number.
 * With VITE_USE_MOCKS=false only these go to the real server; every other
 * endpoint stays on the mock until Member B builds it. Add the numbers here
 * when a backend work package is merged.
 */
export const REAL_ENDPOINTS: readonly string[] = [
  // B-01: auth, users, organization settings and audit log
  'EP-01',
  'EP-02',
  'EP-03',
  'EP-04',
  'EP-05',
  'EP-06',
  'EP-07',
  'EP-08',
  'EP-09',
  'EP-10',
  'EP-11',
  'EP-12',
  'EP-13',
  // B-02 (PR #24): schedule, list, view, edit, cancel and delete meetings
  'EP-14',
  'EP-15',
  'EP-16',
  // B-02 (PR #30): upload a recording, its status, retry, file deletion, playback
  'EP-17',
  'EP-18',
  'EP-19',
  'EP-20',
  'EP-21',
  'EP-22',
  'EP-23',
  // B-03 (PR #34): transcript, speaker labels and speaker mapping
  'EP-24',
  'EP-25',
  // B-04 (PR #38): task review and tracking
  'EP-27',
  'EP-28',
  'EP-29',
  'EP-30',
  'EP-31',
  'EP-32',
  'EP-33',
  'EP-34',
  // Platform model (PR #29): access requests are EP-01 above; Super Admin screens
  'EP-43',
  'EP-44',
  'EP-45',
  'EP-46',
  'EP-47',
  'EP-48',
]

/**
 * True when a request is answered by the mock backend. The request is
 * matched to its contract endpoint, so GET /meetings/{id} (EP-15) can be
 * real while GET /meetings/{id}/transcript (EP-24) is still mocked.
 */
export function isMocked(method: string, path: string, useMocks: boolean = USE_MOCKS): boolean {
  if (useMocks) return true
  const matched = matchEndpoint(method, path.split('?')[0])
  return !matched || !REAL_ENDPOINTS.includes(ENDPOINTS[matched.name].ep)
}
