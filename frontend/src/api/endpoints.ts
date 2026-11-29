import {
  MEETING_ROLES,
  REVIEWER_ROLES,
  ROLES,
  type ApproveTaskRequest,
  type AssignTaskRequest,
  type AuditLogEntry,
  type AuditLogQuery,
  type CreateUserRequest,
  type DashboardByKind,
  type DashboardKind,
  type JoinMeetingResponse,
  type LoginRequest,
  type LogoutRequest,
  type Meeting,
  type MeetingAnalysis,
  type MeetingStatusResponse,
  type OrgSettings,
  type PageQuery,
  type Paginated,
  type Recording,
  type RefreshRequest,
  type RegisterRequest,
  type RejectTaskRequest,
  type Role,
  type ScheduleMeetingRequest,
  type SearchResult,
  type SpeakerMapping,
  type SpeakerMappingRequest,
  type Task,
  type TaskQuery,
  type TokenPair,
  type Transcript,
  type UpdateMeetingRequest,
  type UpdateTaskStatusRequest,
  type UpdateUserRequest,
  type UploadRecordingRequest,
  type User,
} from '../types'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

/** Who may call an endpoint. "PUBLIC" means no access token is needed. */
export type Access = 'PUBLIC' | readonly Role[]

/**
 * One endpoint of the API contract.
 * - Req: query parameters for GET, the body for everything else (void = none).
 * - Res: the JSON response body (void = 204 No Content).
 * Path parameters are written as {name} and filled in by buildPath.
 */
export interface Endpoint<Req, Res> {
  method: HttpMethod
  path: string
  access: Access
  /** The body is sent as multipart/form-data instead of JSON. */
  multipart?: boolean
  /** Extended scope, not Core. */
  extended?: boolean
  /** Extra rule the server checks after the role check. */
  rule?: string
  /** Type-only markers so Req and Res can be read back. Never set at runtime. */
  readonly _request?: Req
  readonly _response?: Res
}

export type RequestOf<E> = E extends Endpoint<infer Req, unknown> ? Req : never
export type ResponseOf<E> = E extends Endpoint<unknown, infer Res> ? Res : never

function endpoint<Req, Res>(
  spec: Omit<Endpoint<Req, Res>, '_request' | '_response'>,
): Endpoint<Req, Res> {
  return spec
}

const ANY_ROLE: readonly Role[] = ROLES
const SUPER_ADMIN: readonly Role[] = ['SUPER_ADMIN']
const DASHBOARD_ROLES: readonly Role[] = ROLES.filter((role) => role !== 'SUPER_ADMIN')

/*
  Every endpoint the frontend needs. backend/openapi.yaml describes the same
  list; change both together. Every request is also filtered by the caller's
  organization on the server.
*/
export const ENDPOINTS = {
  // Auth
  login: endpoint<LoginRequest, TokenPair>({
    method: 'POST',
    path: '/auth/login',
    access: 'PUBLIC',
  }),
  register: endpoint<RegisterRequest, TokenPair>({
    method: 'POST',
    path: '/auth/register',
    access: 'PUBLIC',
    rule: 'Creates the organization and its first user with role SUPER_ADMIN.',
  }),
  refresh: endpoint<RefreshRequest, TokenPair>({
    method: 'POST',
    path: '/auth/refresh',
    access: 'PUBLIC',
  }),
  logout: endpoint<LogoutRequest, void>({
    method: 'POST',
    path: '/auth/logout',
    access: ANY_ROLE,
    rule: 'Revokes the refresh token.',
  }),
  me: endpoint<void, User>({ method: 'GET', path: '/me', access: ANY_ROLE }),

  // Users
  listUsers: endpoint<PageQuery, Paginated<User>>({
    method: 'GET',
    path: '/users',
    access: ['SUPER_ADMIN', ...MEETING_ROLES],
    rule: 'Meeting roles need names for organizers and participants. Same organization only.',
  }),
  createUser: endpoint<CreateUserRequest, User>({
    method: 'POST',
    path: '/users',
    access: SUPER_ADMIN,
    rule: 'Sends an invitation e-mail. The user is invitationPending until a password is set.',
  }),
  updateUser: endpoint<UpdateUserRequest, User>({
    method: 'PATCH',
    path: '/users/{id}',
    access: SUPER_ADMIN,
  }),
  deactivateUser: endpoint<void, User>({
    method: 'POST',
    path: '/users/{id}/deactivate',
    access: SUPER_ADMIN,
    rule: 'A Super Admin cannot deactivate their own account.',
  }),
  reactivateUser: endpoint<void, User>({
    method: 'POST',
    path: '/users/{id}/reactivate',
    access: SUPER_ADMIN,
  }),

  // Meetings
  listMeetings: endpoint<PageQuery, Paginated<Meeting>>({
    method: 'GET',
    path: '/meetings',
    access: MEETING_ROLES,
    rule: 'Only meetings the caller organizes or is invited to (CEO sees all).',
  }),
  scheduleMeeting: endpoint<ScheduleMeetingRequest, Meeting>({
    method: 'POST',
    path: '/meetings',
    access: REVIEWER_ROLES,
    rule: 'A live meeting must start in the future and end after it starts.',
  }),
  getMeeting: endpoint<void, Meeting>({
    method: 'GET',
    path: '/meetings/{id}',
    access: MEETING_ROLES,
  }),
  updateMeeting: endpoint<UpdateMeetingRequest, Meeting>({
    method: 'PATCH',
    path: '/meetings/{id}',
    access: REVIEWER_ROLES,
    rule: 'Organizer only, and only while SCHEDULED.',
  }),
  cancelMeeting: endpoint<void, Meeting>({
    method: 'POST',
    path: '/meetings/{id}/cancel',
    access: REVIEWER_ROLES,
    rule: 'Organizer only, and only while SCHEDULED. Live or ended meetings return INVALID_STATE.',
  }),
  joinMeeting: endpoint<void, JoinMeetingResponse>({
    method: 'POST',
    path: '/meetings/{id}/join',
    access: MEETING_ROLES,
    rule: 'Invited participants only, while LIVE. The token is short-lived.',
  }),
  startMeeting: endpoint<void, Meeting>({
    method: 'POST',
    path: '/meetings/{id}/start',
    access: REVIEWER_ROLES,
    rule: 'Organizer (host) only. SCHEDULED -> LIVE.',
  }),
  endMeeting: endpoint<void, Meeting>({
    method: 'POST',
    path: '/meetings/{id}/end',
    access: REVIEWER_ROLES,
    rule: 'Host only. LIVE -> RECORDED, then processing starts.',
  }),
  uploadRecording: endpoint<UploadRecordingRequest, Recording>({
    method: 'POST',
    path: '/meetings/{id}/upload',
    access: REVIEWER_ROLES,
    multipart: true,
    rule: 'Source must be UPLOAD and consentConfirmed must be true. MP3, WAV, M4A, OGG or WebM, up to 500 MB and 3 hours.',
  }),
  getMeetingStatus: endpoint<void, MeetingStatusResponse>({
    method: 'GET',
    path: '/meetings/{id}/status',
    access: MEETING_ROLES,
  }),

  // Transcript and analysis
  getTranscript: endpoint<void, Transcript>({
    method: 'GET',
    path: '/meetings/{id}/transcript',
    access: MEETING_ROLES,
  }),
  getSpeakerMapping: endpoint<void, SpeakerMapping[]>({
    method: 'GET',
    path: '/meetings/{id}/speaker-mapping',
    access: REVIEWER_ROLES,
    rule: 'Uploaded recordings only.',
  }),
  saveSpeakerMapping: endpoint<SpeakerMappingRequest, SpeakerMapping[]>({
    method: 'PUT',
    path: '/meetings/{id}/speaker-mapping',
    access: REVIEWER_ROLES,
    rule: 'Uploads only, while AWAITING_SPEAKER_MAPPING. Moves the meeting to ANALYZING.',
  }),
  getAnalysis: endpoint<void, MeetingAnalysis>({
    method: 'GET',
    path: '/meetings/{id}/analysis',
    access: MEETING_ROLES,
  }),

  // Tasks
  listTasks: endpoint<TaskQuery, Paginated<Task>>({
    method: 'GET',
    path: '/tasks',
    access: MEETING_ROLES,
    rule: 'mine=true returns tasks owned by the caller.',
  }),
  listMeetingTasks: endpoint<void, Task[]>({
    method: 'GET',
    path: '/meetings/{id}/tasks',
    access: MEETING_ROLES,
  }),
  approveTask: endpoint<ApproveTaskRequest, Task>({
    method: 'POST',
    path: '/tasks/{id}/approve',
    access: REVIEWER_ROLES,
    rule: 'SUGGESTED -> APPROVED. Sets reviewedBy.',
  }),
  rejectTask: endpoint<RejectTaskRequest, Task>({
    method: 'POST',
    path: '/tasks/{id}/reject',
    access: REVIEWER_ROLES,
    rule: 'SUGGESTED -> REJECTED. Sets reviewedBy.',
  }),
  updateTaskStatus: endpoint<UpdateTaskStatusRequest, Task>({
    method: 'PATCH',
    path: '/tasks/{id}/status',
    access: MEETING_ROLES,
    rule: 'Owner or reviewer. Must follow TASK_TRANSITIONS; not for SUGGESTED tasks.',
  }),
  assignTask: endpoint<AssignTaskRequest, Task>({
    method: 'PATCH',
    path: '/tasks/{id}/assign',
    access: REVIEWER_ROLES,
    rule: 'Only APPROVED or IN_PROGRESS tasks.',
  }),

  // Dashboards, search, admin
  getDashboard: endpoint<void, DashboardByKind[DashboardKind]>({
    method: 'GET',
    path: '/dashboards/{role}',
    access: DASHBOARD_ROLES,
    rule: "{role} must match the caller's role (ceo, pm, employee, hr, marketing).",
  }),
  search: endpoint<{ q: string }, SearchResult[]>({
    method: 'GET',
    path: '/search',
    access: MEETING_ROLES,
    extended: true,
  }),
  getAuditLog: endpoint<AuditLogQuery, Paginated<AuditLogEntry>>({
    method: 'GET',
    path: '/audit-log',
    access: SUPER_ADMIN,
  }),
  getSettings: endpoint<void, OrgSettings>({
    method: 'GET',
    path: '/settings',
    access: ANY_ROLE,
    rule: 'Everyone reads the consent text and default language.',
  }),
  updateSettings: endpoint<OrgSettings, OrgSettings>({
    method: 'PUT',
    path: '/settings',
    access: SUPER_ADMIN,
  }),
} as const

export type EndpointName = keyof typeof ENDPOINTS

/** Fills {name} placeholders, e.g. buildPath('/meetings/{id}', { id: 'm-1' }). */
export function buildPath(path: string, params: Record<string, string> = {}): string {
  return path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name]
    if (value === undefined) throw new Error(`Missing path parameter "${name}" for ${path}`)
    return encodeURIComponent(value)
  })
}

/** Turns a query object into "?a=1&b=2", skipping empty values. */
export function buildQuery(query: object | undefined): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}
