import { ENDPOINTS, matchEndpoint } from './endpoints'

/** Backend base URL including the version, e.g. http://localhost:8000/api/v1 (CI-02). */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1'

/** The endpoint groups that can be switched between the mock and the real server. */
export type EndpointGroup = 'auth' | 'meetings' | 'recordings' | 'tasks' | 'dashboard'

/** For each group, true when it is answered by the mock backend. */
export type MockFlags = Record<EndpointGroup, boolean>

/** A flag is on unless it is exactly "false", so the app works before the backend exists. */
function flag(value: string | undefined): boolean {
  return value !== 'false'
}

/** The flags from .env: VITE_MOCK_AUTH, VITE_MOCK_MEETINGS and so on. */
export const MOCK_FLAGS: MockFlags = {
  auth: flag(import.meta.env.VITE_MOCK_AUTH),
  meetings: flag(import.meta.env.VITE_MOCK_MEETINGS),
  recordings: flag(import.meta.env.VITE_MOCK_RECORDINGS),
  tasks: flag(import.meta.env.VITE_MOCK_TASKS),
  dashboard: flag(import.meta.env.VITE_MOCK_DASHBOARD),
}

/**
 * Which group each endpoint belongs to, by SDS Appendix F number.
 * - auth: sign-in, users, organization settings, audit log and the platform screens
 * - meetings: schedule and manage meetings, and the live room
 * - recordings: upload, processing status, playback, transcript, speakers, analysis
 * - tasks: task review and tracking
 * - dashboard: dashboard, search and notifications
 */
export function groupOf(ep: string): EndpointGroup {
  const n = Number(ep.slice(3))
  if (n <= 13 || n >= 43) return 'auth'
  if (n <= 16 || n >= 38) return 'meetings'
  if (n <= 26) return 'recordings'
  if (n <= 34) return 'tasks'
  return 'dashboard'
}

/**
 * Endpoints the backend already serves, by SDS Appendix F number. A group
 * switched to the real server sends only these; the rest of the group stays
 * on the mock until Member B builds them. Add the numbers here when a backend
 * work package is merged.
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
  // B-04 (PRs #42, #43): summary, decisions and risks; run the analysis again
  'EP-26',
  // B-04 (PR #38): task review and tracking
  'EP-27',
  'EP-28',
  'EP-29',
  'EP-30',
  'EP-31',
  'EP-32',
  'EP-33',
  'EP-34',
  // B-05 (PRs #46, #47, #48): role dashboards, search and notifications
  'EP-35',
  'EP-36',
  'EP-37',
  // B-03 (PRs #51 to #53): live meetings on LiveKit; EP-42 is LiveKit's own webhook
  'EP-38',
  'EP-39',
  'EP-40',
  'EP-41',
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
 * real while POST /meetings/{id}/start (EP-38) is still mocked.
 * While auth is mocked everything is: the real server would refuse the
 * mock's sign-in tokens.
 */
export function isMocked(method: string, path: string, flags: MockFlags = MOCK_FLAGS): boolean {
  if (flags.auth) return true
  const matched = matchEndpoint(method, path.split('?')[0])
  if (!matched) return true
  const ep = ENDPOINTS[matched.name].ep
  return flags[groupOf(ep)] || !REAL_ENDPOINTS.includes(ep)
}
