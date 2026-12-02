import {
  MANAGER_ROLES,
  MEETING_ROLES,
  ROLES,
  type ApproveBatchRequest,
  type ApproveBatchResponse,
  type ApproveTaskRequest,
  type AuditEvent,
  type AuditEventQuery,
  type CreateTaskRequest,
  type CreateUploadSessionRequest,
  type CreateUserRequest,
  type CreateUserResponse,
  type Dashboard,
  type DashboardQuery,
  type DirectoryEntry,
  type EditTaskRequest,
  type JoinToken,
  type JoinTokenRequest,
  type LoginRequest,
  type LogoutRequest,
  type Meeting,
  type MeetingAnalysis,
  type MeetingQuery,
  type MyTasksQuery,
  type NotificationList,
  type OrgSettings,
  type PageQuery,
  type Paginated,
  type PasswordLink,
  type PasswordResetConfirm,
  type PasswordResetRequest,
  type PlaybackUrl,
  type ReassignTaskRequest,
  type RecordingStatusResponse,
  type RefreshRequest,
  type RegisterOrganizationRequest,
  type RejectTaskRequest,
  type Role,
  type RoomState,
  type ScheduleMeetingRequest,
  type SearchQuery,
  type SearchResult,
  type SpeakerMappingRequest,
  type SpeakerSummary,
  type StartMeetingRequest,
  type Task,
  type TaskHistoryEntry,
  type TokenPair,
  type TranscriptSegment,
  type UpdateMeetingRequest,
  type UpdateProfileRequest,
  type UpdateTaskStatusRequest,
  type UpdateUserRequest,
  type UploadSession,
  type User,
} from '../types'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

/** Who may call an endpoint. "PUBLIC" means no access token is needed. */
export type Access = 'PUBLIC' | readonly Role[]

/**
 * One endpoint of the API contract (SRS Appendix F, all under /api/v1).
 * - Req: query parameters for GET, the body for everything else (void = none).
 * - Res: the JSON response body (void = 204 No Content).
 * Path parameters are written as {name} and filled in by buildPath.
 */
export interface Endpoint<Req, Res> {
  /** Endpoint id in SRS Appendix F. */
  ep: string
  method: HttpMethod
  path: string
  access: Access
  /** The body is raw bytes (an upload chunk), not JSON. */
  binary?: boolean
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

const ALL: readonly Role[] = ROLES
const SUPER_ADMIN: readonly Role[] = ['SUPER_ADMIN']
const ORGANIZER_RULE = 'Organizer of the meeting only.'
const VIEWER_RULE = 'CEO sees all meetings; others only meetings they take part in (Table 15).'
const REVIEWER_RULE = "The meeting's organizer or the CEO (BR-03)."

/*
  Every endpoint the frontend calls, in the order of SRS Appendix F.
  backend/openapi.yaml describes the same list (plus EP-42, the RTC server
  callback, which the browser never calls). Every request is also limited
  to the caller's organization on the server (FR-UM-13).
*/
export const ENDPOINTS = {
  // ---- Auth (EP-01 to EP-06)
  registerOrganization: endpoint<RegisterOrganizationRequest, TokenPair>({
    ep: 'EP-01',
    method: 'POST',
    path: '/auth/register-organization',
    access: 'PUBLIC',
    rule: 'Creates the organization and its first user with role SUPER_ADMIN.',
  }),
  login: endpoint<LoginRequest, TokenPair>({
    ep: 'EP-02',
    method: 'POST',
    path: '/auth/login',
    access: 'PUBLIC',
    rule: 'Five failed attempts lock the account for 15 minutes (ACCOUNT_LOCKED).',
  }),
  refresh: endpoint<RefreshRequest, TokenPair>({
    ep: 'EP-03',
    method: 'POST',
    path: '/auth/refresh',
    access: 'PUBLIC',
  }),
  logout: endpoint<LogoutRequest, void>({
    ep: 'EP-04',
    method: 'POST',
    path: '/auth/logout',
    access: ALL,
    rule: 'Revokes the refresh token.',
  }),
  requestPasswordReset: endpoint<PasswordResetRequest, void>({
    ep: 'EP-05',
    method: 'POST',
    path: '/auth/password-reset/request',
    access: 'PUBLIC',
    rule: 'Same response whether or not the address is registered.',
  }),
  confirmPasswordReset: endpoint<PasswordResetConfirm, void>({
    ep: 'EP-06',
    method: 'POST',
    path: '/auth/password-reset/confirm',
    access: 'PUBLIC',
    rule: 'Token from a reset or invitation link; valid 30 minutes, usable once.',
  }),

  // ---- Users and organization (EP-07 to EP-13)
  listUsers: endpoint<PageQuery, Paginated<User>>({
    ep: 'EP-07',
    method: 'GET',
    path: '/users',
    access: SUPER_ADMIN,
  }),
  createUser: endpoint<CreateUserRequest, CreateUserResponse>({
    ep: 'EP-07',
    method: 'POST',
    path: '/users',
    access: SUPER_ADMIN,
    rule: 'The account starts as INVITED with a one-time password link.',
  }),
  updateUser: endpoint<UpdateUserRequest, User>({
    ep: 'EP-08',
    method: 'PATCH',
    path: '/users/{id}',
    access: SUPER_ADMIN,
    rule: 'The organization keeps at least one active Super Admin (LAST_SUPER_ADMIN).',
  }),
  issuePasswordLink: endpoint<void, PasswordLink>({
    ep: 'EP-09',
    method: 'POST',
    path: '/users/{id}/password-link',
    access: SUPER_ADMIN,
  }),
  userDirectory: endpoint<void, DirectoryEntry[]>({
    ep: 'EP-10',
    method: 'GET',
    path: '/users/directory',
    access: MANAGER_ROLES,
    rule: 'Active users only, for the participant and owner pickers.',
  }),
  getProfile: endpoint<void, User>({
    ep: 'EP-11',
    method: 'GET',
    path: '/users/me',
    access: ALL,
  }),
  updateProfile: endpoint<UpdateProfileRequest, User>({
    ep: 'EP-11',
    method: 'PATCH',
    path: '/users/me',
    access: ALL,
    rule: 'A new password needs the current password.',
  }),
  getSettings: endpoint<void, OrgSettings>({
    ep: 'EP-12',
    method: 'GET',
    path: '/organization/settings',
    access: SUPER_ADMIN,
  }),
  updateSettings: endpoint<OrgSettings, OrgSettings>({
    ep: 'EP-12',
    method: 'PUT',
    path: '/organization/settings',
    access: SUPER_ADMIN,
    rule: 'Retention 0 to 365 days.',
  }),
  listAuditEvents: endpoint<AuditEventQuery, Paginated<AuditEvent>>({
    ep: 'EP-13',
    method: 'GET',
    path: '/audit-events',
    access: SUPER_ADMIN,
  }),

  // ---- Meetings (EP-14 to EP-16)
  scheduleMeeting: endpoint<ScheduleMeetingRequest, Meeting>({
    ep: 'EP-14',
    method: 'POST',
    path: '/meetings',
    access: MANAGER_ROLES,
    rule: 'Start in the future; at least one participant besides the organizer.',
  }),
  listMeetings: endpoint<MeetingQuery, Paginated<Meeting>>({
    ep: 'EP-14',
    method: 'GET',
    path: '/meetings',
    access: MEETING_ROLES,
    rule: VIEWER_RULE,
  }),
  getMeeting: endpoint<void, Meeting>({
    ep: 'EP-15',
    method: 'GET',
    path: '/meetings/{id}',
    access: MEETING_ROLES,
    rule: VIEWER_RULE,
  }),
  updateMeeting: endpoint<UpdateMeetingRequest, Meeting>({
    ep: 'EP-15',
    method: 'PATCH',
    path: '/meetings/{id}',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} After the start only title and agenda (and upload participants).`,
  }),
  cancelMeeting: endpoint<void, Meeting>({
    ep: 'EP-16',
    method: 'POST',
    path: '/meetings/{id}/cancel',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Only while SCHEDULED and without a recording.`,
  }),
  deleteMeeting: endpoint<void, void>({
    ep: 'EP-16',
    method: 'DELETE',
    path: '/meetings/{id}',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Refused while a task is APPROVED or IN_PROGRESS (BR-10).`,
  }),

  // ---- Recordings (EP-17 to EP-23)
  createUploadSession: endpoint<CreateUploadSessionRequest, UploadSession>({
    ep: 'EP-17',
    method: 'POST',
    path: '/meetings/{id}/recordings',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Consent required; MP3, WAV, M4A, OGG or WebM up to 500 MB.`,
  }),
  uploadChunk: endpoint<Blob, void>({
    ep: 'EP-18',
    method: 'PUT',
    path: '/recordings/{id}/chunks/{n}',
    access: MANAGER_ROLES,
    binary: true,
    rule: 'Chunks are numbered from 0.',
  }),
  completeUpload: endpoint<void, RecordingStatusResponse>({
    ep: 'EP-19',
    method: 'POST',
    path: '/recordings/{id}/complete',
    access: MANAGER_ROLES,
    rule: 'All chunks received; at most three hours long. Status Uploaded, then Queued.',
  }),
  getRecordingStatus: endpoint<void, RecordingStatusResponse>({
    ep: 'EP-20',
    method: 'GET',
    path: '/recordings/{id}/status',
    access: MEETING_ROLES,
    rule: VIEWER_RULE,
  }),
  retryRecording: endpoint<void, RecordingStatusResponse>({
    ep: 'EP-21',
    method: 'POST',
    path: '/recordings/{id}/retry',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Only when FAILED.`,
  }),
  deleteRecordingFile: endpoint<void, void>({
    ep: 'EP-22',
    method: 'DELETE',
    path: '/recordings/{id}/file',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Transcript, analysis and tasks are kept.`,
  }),
  getPlaybackUrl: endpoint<void, PlaybackUrl>({
    ep: 'EP-23',
    method: 'GET',
    path: '/recordings/{id}/playback-url',
    access: MEETING_ROLES,
    rule: `${VIEWER_RULE} Time-limited link.`,
  }),

  // ---- Transcript and analysis (EP-24 to EP-26)
  getTranscript: endpoint<PageQuery, Paginated<TranscriptSegment>>({
    ep: 'EP-24',
    method: 'GET',
    path: '/meetings/{id}/transcript',
    access: MEETING_ROLES,
    rule: VIEWER_RULE,
  }),
  listSpeakers: endpoint<void, SpeakerSummary[]>({
    ep: 'EP-25',
    method: 'GET',
    path: '/meetings/{id}/speakers',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Uploaded recordings only.`,
  }),
  saveSpeakerMapping: endpoint<SpeakerMappingRequest, RecordingStatusResponse>({
    ep: 'EP-25',
    method: 'PUT',
    path: '/meetings/{id}/speaker-mapping',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Uploads only; a label maps to one participant or Unknown.`,
  }),
  getAnalysis: endpoint<void, MeetingAnalysis>({
    ep: 'EP-26',
    method: 'GET',
    path: '/meetings/{id}/analysis',
    access: MEETING_ROLES,
    rule: VIEWER_RULE,
  }),
  rerunAnalysis: endpoint<void, RecordingStatusResponse>({
    ep: 'EP-26',
    method: 'POST',
    path: '/meetings/{id}/analysis/rerun',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Replaces only unreviewed suggestions (FR-MA-09).`,
  }),

  // ---- Tasks (EP-27 to EP-34)
  listMeetingTasks: endpoint<void, Task[]>({
    ep: 'EP-27',
    method: 'GET',
    path: '/meetings/{id}/tasks',
    access: MEETING_ROLES,
    rule: 'Approved tasks for viewers; suggested and rejected tasks only for reviewers.',
  }),
  reviewQueue: endpoint<void, Task[]>({
    ep: 'EP-28',
    method: 'GET',
    path: '/tasks/review-queue',
    access: MANAGER_ROLES,
    rule: `Suggested tasks of meetings the caller may review. ${REVIEWER_RULE}`,
  }),
  editTask: endpoint<EditTaskRequest, Task>({
    ep: 'EP-29',
    method: 'PATCH',
    path: '/tasks/{id}',
    access: MANAGER_ROLES,
    rule: `${REVIEWER_RULE} Suggested tasks only.`,
  }),
  approveTask: endpoint<ApproveTaskRequest, Task>({
    ep: 'EP-30',
    method: 'POST',
    path: '/tasks/{id}/approve',
    access: MANAGER_ROLES,
    rule: `${REVIEWER_RULE} An active owner is required (BR-11).`,
  }),
  approveTasksBatch: endpoint<ApproveBatchRequest, ApproveBatchResponse>({
    ep: 'EP-30',
    method: 'POST',
    path: '/tasks/approve-batch',
    access: MANAGER_ROLES,
    rule: 'Tasks without an owner are skipped and listed.',
  }),
  rejectTask: endpoint<RejectTaskRequest, Task>({
    ep: 'EP-31',
    method: 'POST',
    path: '/tasks/{id}/reject',
    access: MANAGER_ROLES,
    rule: `${REVIEWER_RULE} Rejected is final.`,
  }),
  reassignTask: endpoint<ReassignTaskRequest, Task>({
    ep: 'EP-31',
    method: 'POST',
    path: '/tasks/{id}/reassign',
    access: MANAGER_ROLES,
    rule: `${REVIEWER_RULE} Approved or in-progress tasks only.`,
  }),
  addManualTask: endpoint<CreateTaskRequest, Task>({
    ep: 'EP-32',
    method: 'POST',
    path: '/meetings/{id}/tasks',
    access: MANAGER_ROLES,
    rule: `${REVIEWER_RULE} Created as Approved with origin MANUAL.`,
  }),
  myTasks: endpoint<MyTasksQuery, Paginated<Task>>({
    ep: 'EP-33',
    method: 'GET',
    path: '/tasks/mine',
    access: MEETING_ROLES,
    rule: 'Approved, in-progress and completed tasks owned by the caller (BR-02).',
  }),
  updateTaskStatus: endpoint<UpdateTaskStatusRequest, Task>({
    ep: 'EP-33',
    method: 'POST',
    path: '/tasks/{id}/status',
    access: MEETING_ROLES,
    rule: 'The assignee only; transitions of Table 16.',
  }),
  taskHistory: endpoint<void, TaskHistoryEntry[]>({
    ep: 'EP-34',
    method: 'GET',
    path: '/tasks/{id}/history',
    access: MEETING_ROLES,
    rule: 'Reviewers of the meeting and the assignee.',
  }),

  // ---- Dashboard, search, notifications (EP-35 to EP-37)
  getDashboard: endpoint<DashboardQuery, Dashboard>({
    ep: 'EP-35',
    method: 'GET',
    path: '/dashboard',
    access: ALL,
    rule: "The dashboard of the caller's role (Table 17).",
  }),
  search: endpoint<SearchQuery, SearchResult[]>({
    ep: 'EP-36',
    method: 'GET',
    path: '/search',
    access: MEETING_ROLES,
    extended: true,
    rule: 'At least two characters; only records the caller may see.',
  }),
  listNotifications: endpoint<void, NotificationList>({
    ep: 'EP-37',
    method: 'GET',
    path: '/notifications',
    access: ALL,
    extended: true,
  }),
  markNotificationRead: endpoint<void, void>({
    ep: 'EP-37',
    method: 'POST',
    path: '/notifications/{id}/read',
    access: ALL,
    extended: true,
  }),
  markAllNotificationsRead: endpoint<void, void>({
    ep: 'EP-37',
    method: 'POST',
    path: '/notifications/read-all',
    access: ALL,
    extended: true,
  }),

  // ---- Live meetings (EP-38 to EP-41)
  startMeeting: endpoint<StartMeetingRequest, JoinToken>({
    ep: 'EP-38',
    method: 'POST',
    path: '/meetings/{id}/start',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} SCHEDULED, at or after the start time, notice acknowledged.`,
  }),
  issueJoinToken: endpoint<JoinTokenRequest, JoinToken>({
    ep: 'EP-39',
    method: 'POST',
    path: '/meetings/{id}/join-token',
    access: MEETING_ROLES,
    rule: 'Invited participants only, while IN_PROGRESS, at most 10 present, notice acknowledged.',
  }),
  endMeeting: endpoint<void, RecordingStatusResponse>({
    ep: 'EP-40',
    method: 'POST',
    path: '/meetings/{id}/end',
    access: MANAGER_ROLES,
    rule: `${ORGANIZER_RULE} Ends for everyone; processing starts (Recorded, then Queued).`,
  }),
  getRoomState: endpoint<void, RoomState>({
    ep: 'EP-41',
    method: 'GET',
    path: '/meetings/{id}/room',
    access: MEETING_ROLES,
    rule: 'Participants of the meeting.',
  }),
} as const

export type EndpointName = keyof typeof ENDPOINTS

/**
 * Finds which contract endpoint a request is for, e.g. GET /meetings/m-1 is
 * getMeeting with { id: 'm-1' }. Literal paths win over {params}, so
 * /users/me is getProfile, not updateUser. Pass the path without a query.
 */
export function matchEndpoint(method: string, path: string) {
  let best: { name: EndpointName; params: Record<string, string>; score: number } | null = null
  for (const [name, endpoint] of Object.entries(ENDPOINTS)) {
    if (endpoint.method !== method) continue
    const pattern = new RegExp('^' + endpoint.path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)') + '$')
    const match = pattern.exec(path)
    if (!match) continue
    const score = (endpoint.path.match(/\{/g) ?? []).length
    if (!best || score < best.score) {
      best = { name: name as EndpointName, params: match.groups ?? {}, score }
    }
  }
  return best
}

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
