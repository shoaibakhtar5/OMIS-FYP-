import { ENDPOINTS, matchEndpoint, type EndpointName } from '../api/endpoints'
import { ApiRequestError } from '../api/errors'
import {
  canTransition,
  isRole,
  MAX_LIVE_PARTICIPANTS,
  MAX_UPLOAD_BYTES,
  RECORDING_FORMATS,
  RETENTION_MAX_DAYS,
  type ApproveTaskRequest,
  type AuditEvent,
  type CreateTaskRequest,
  type CreateUploadRequest,
  type CreateUserRequest,
  type EditTaskRequest,
  type Meeting,
  type OrgSettings,
  type Paginated,
  type ProcessingStatus,
  type Recording,
  type RecordingStatusResponse,
  type OrganizationAccessRequest,
  type PlatformAuditEvent,
  type PlatformOrganization,
  type RejectOrganizationRequest,
  type Role,
  type ScheduleMeetingRequest,
  type SearchResult,
  type SearchResultType,
  type SpeakerMappingRequest,
  type Task,
  type TaskHistoryEntry,
  type TaskStatus,
  type UpdateMeetingRequest,
  type UpdateProfileRequest,
  type UpdateUserRequest,
  type User,
} from '../types'
import { buildDashboard } from './dashboards'
import { demoAudioUrl } from './demoAudio'
import {
  MOCK_ANALYSES,
  MOCK_ATTENDANCE,
  MOCK_AUDIT_EVENTS,
  MOCK_MEETINGS,
  MOCK_NOTIFICATIONS,
  MOCK_RECORDINGS,
  MOCK_SETTINGS,
  MOCK_SPEAKER_MAPPINGS,
  MOCK_TASK_HISTORY,
  MOCK_TASKS,
  MOCK_TRANSCRIPTS,
} from './data'
import { MOCK_PLATFORM_ORGS, type OrganizationRecord } from './platform'
import type { MeetingRecord, TaskRecord } from './records'
import { MOCK_EXTRA_USERS, MOCK_ORG_ID, MOCK_USERS, MOCK_WRONG_PASSWORD } from './users'

/*
  Fake backend. It answers the endpoint groups whose VITE_MOCK_* flag is not
  "false", and the endpoints the real server does not serve yet (isMocked and
  REAL_ENDPOINTS in api/config.ts). It answers every endpoint of SRS Appendix F and copies the rules the real
  server must enforce: tokens, organization filtering, the role-permission
  matrix (Table 15), meeting states, consent, task transitions (Table 16).
  Data lives in memory and resets on page reload.
*/

/** Artificial delay so loading states are visible. Tests set it to 0. */
export const mockSettings = {
  delayMs: 300,
  /** Dashboard widgets that fail on purpose, to try the error state (FR-DB-07). */
  failWidgets: [] as string[],
  /** A re-run of the analysis fails on purpose: the meeting is Ready again with
   * the previous analysis, as when the worker's re-run fails (FR-MA-09). */
  failAnalysisRuns: false,
}

const LOCK_AFTER_FAILURES = 5
const LOCK_MINUTES = 15
const CHUNK_SIZE = 5 * 1024 * 1024

/**
 * An upload in progress (EP-17). The meeting it describes is created only
 * when the upload completes (EP-19), so an abandoned upload leaves nothing.
 */
interface UploadSessionRecord {
  recordingId: string
  meetingId: string
  uploaderId: string
  orgId: string
  meeting: Pick<CreateUploadRequest, 'title' | 'heldAt' | 'language' | 'agenda'> & {
    participantIds: string[]
  }
  fileName: string
  sizeBytes: number
  format: Recording['format']
  totalChunks: number
  received: number[]
}

/** An audit event and the organization it belongs to (null: platform only). */
type AuditRecord = AuditEvent & { orgId: string | null }

/** Platform events of the demo organizations, for the Super Admin's audit log. */
const PLATFORM_AUDIT: AuditRecord[] = [
  platformEvent(
    'pa-5',
    'organization_requested',
    'org-req-1',
    'Margalla Foods',
    '2026-11-30T09:15:00Z',
  ),
  platformEvent(
    'pa-4',
    'organization_requested',
    'org-req-2',
    'Indus Logistics',
    '2026-11-28T13:40:00Z',
  ),
  platformEvent(
    'pa-3',
    'organization_rejected',
    'org-rej-1',
    'Quick Cab Rentals',
    '2026-11-11T08:30:00Z',
    true,
  ),
  platformEvent(
    'pa-2',
    'organization_suspended',
    'org-saffron',
    'Saffron Studio',
    '2026-11-05T06:00:00Z',
    true,
  ),
  platformEvent(
    'pa-1',
    'organization_approved',
    MOCK_ORG_ID,
    'Nexora Technologies',
    '2026-09-01T04:00:00Z',
    true,
  ),
]

function platformEvent(
  id: string,
  action: string,
  orgId: string,
  label: string,
  createdAt: string,
  bySuperAdmin = false,
): AuditRecord {
  return {
    id,
    actorId: bySuperAdmin ? MOCK_USERS.SUPER_ADMIN.id : null,
    actorName: bySuperAdmin ? MOCK_USERS.SUPER_ADMIN.name : null,
    action,
    objectType: 'organization',
    objectId: orgId,
    objectLabel: label,
    createdAt,
    orgId,
  }
}

function freshDb() {
  return structuredClone({
    users: [...Object.values(MOCK_USERS), ...MOCK_EXTRA_USERS],
    meetings: MOCK_MEETINGS,
    attendance: MOCK_ATTENDANCE,
    recordings: MOCK_RECORDINGS,
    transcripts: MOCK_TRANSCRIPTS,
    mappings: MOCK_SPEAKER_MAPPINGS,
    analyses: MOCK_ANALYSES,
    tasks: MOCK_TASKS,
    history: MOCK_TASK_HISTORY,
    // The demo audit log belongs to the demo organization.
    audit: [
      ...MOCK_AUDIT_EVENTS.map((e): AuditRecord => ({ ...e, orgId: MOCK_ORG_ID })),
      ...PLATFORM_AUDIT,
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    organizations: MOCK_PLATFORM_ORGS as OrganizationRecord[],
    notifications: MOCK_NOTIFICATIONS,
    settings: MOCK_SETTINGS,
    uploads: [] as UploadSessionRecord[],
    failedLogins: {} as Record<string, { count: number; lockedUntil: string | null }>,
    usedResetTokens: [] as string[],
    /** Recordings that move one stage per status poll (new uploads, ended meetings). */
    simulated: [] as string[],
  })
}

let db = freshDb()
let nextId = 100

/** Demo user per role that a real signed-in user stands in for (mixed mode). */
let standInIds: Record<Role, string> = freshStandIns()

function freshStandIns(): Record<Role, string> {
  return Object.fromEntries(Object.entries(MOCK_USERS).map(([role, u]) => [role, u.id])) as Record<
    Role,
    string
  >
}

/** Restores the mock data (used by tests). */
export function resetMockData() {
  db = freshDb()
  standInIds = freshStandIns()
}

function fail(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw new ApiRequestError(status, code, message, details)
}

function newId(prefix: string) {
  nextId += 1
  return `${prefix}-${nextId}`
}

const now = () => new Date().toISOString()

function tokensFor(user: User) {
  return {
    accessToken: `mock-access-${user.id}`,
    refreshToken: `mock-refresh-${user.id}`,
    expiresIn: 1800,
  }
}

function userFromToken(token: string | null): User {
  const id = token?.startsWith('mock-access-') ? token.slice('mock-access-'.length) : null
  const user = id
    ? db.users.find((candidate) => candidate.id === id && candidate.status === 'ACTIVE')
    : token && standInFor(token)
  if (!user) fail(401, 'UNAUTHORIZED', 'Your session has ended. Log in again.')
  requireOrganizationActive(user)
  return user
}

/** The claims of a real access token that the mock needs (no signature check). */
interface RealClaims {
  sub: string
  org: string
  role: Role
}

function readRealToken(token: string): RealClaims | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(payload)) as Partial<RealClaims>
    if (!claims.sub || !claims.org || !isRole(claims.role)) return null
    return claims as RealClaims
  } catch {
    return null
  }
}

/**
 * Mixed mode: the real server signed the user in, but this group is still
 * mocked. The real user takes the place of the demo user with the same role:
 * their id and organization id replace the demo ones in the mock data, so
 * "my meetings", "my tasks" and organizer checks work for them.
 */
function standInFor(token: string): User | undefined {
  const claims = readRealToken(token)
  if (!claims) return undefined
  const known = db.users.find((u) => u.id === claims.sub)
  if (known) return known.status === 'ACTIVE' ? known : undefined

  const standIn = db.users.find((u) => u.id === standInIds[claims.role])
  if (!standIn) return undefined
  const text = JSON.stringify(db)
    .replaceAll(JSON.stringify(standIn.id), JSON.stringify(claims.sub))
    .replaceAll(JSON.stringify(standIn.orgId), JSON.stringify(claims.org))
  db = JSON.parse(text) as typeof db
  standInIds[claims.role] = claims.sub
  return db.users.find((u) => u.id === claims.sub)
}

/**
 * EP-11 returns the user with the organization name, for the header (UI-01),
 * and the organization's recording notice (BR-05). Only the demo
 * organization has settings in the mock.
 */
function profileOf(user: User): User {
  return {
    ...user,
    organizationName: organization(user.orgId)?.name ?? null,
    consentText: user.orgId === MOCK_ORG_ID ? db.settings.consentText : null,
  }
}

/**
 * Participants besides the organizer, as the B-01/B-02 server checks them:
 * at least one (NO_PARTICIPANTS), each an active user of the organization,
 * and never the Super Admin, who may not read meeting content
 * (INVALID_PARTICIPANT, BR-07).
 */
function checkParticipants(orgUsers: User[], organizerId: string, ids: string[]): string[] {
  const others = [...new Set(ids.filter((pid) => pid !== organizerId))]
  if (others.length === 0) {
    fail(400, 'NO_PARTICIPANTS', 'Add at least one participant besides yourself.')
  }
  for (const pid of others) {
    const p = orgUsers.find((u) => u.id === pid)
    if (!p || p.status !== 'ACTIVE' || p.role === 'SUPER_ADMIN') {
      fail(400, 'INVALID_PARTICIPANT', 'Participants must be active users of your organization.')
    }
  }
  return others
}

/** An upload in progress, only for the person who started it. */
function uploadOf(user: User, recordingId: string): UploadSessionRecord {
  const session = db.uploads.find((s) => s.recordingId === recordingId)
  if (!session || session.uploaderId !== user.id) {
    fail(404, 'NOT_FOUND', 'This upload does not exist.')
  }
  return session
}

/** An audit record as the organization's log shows it, without the organization id. */
function withoutOrg(record: AuditRecord): AuditEvent {
  const event: AuditEvent & { orgId?: string | null } = { ...record }
  delete event.orgId
  return event
}

/** Filters shared by the organization and platform audit logs. */
function auditMatches(e: AuditRecord, query: URLSearchParams): boolean {
  const from = query.get('from')
  const to = query.get('to')
  const actorId = query.get('actorId')
  const action = query.get('action')
  return (
    (!from || new Date(e.createdAt) >= new Date(from)) &&
    (!to || new Date(e.createdAt) <= new Date(to)) &&
    (!actorId || e.actorId === actorId) &&
    (!action || e.action === action)
  )
}

/** An organization in the state an action needs (404 / 409 INVALID_STATE). */
function findOrganization(
  id: string,
  status: OrganizationRecord['status'],
  wrongState: string,
): OrganizationRecord {
  const org = organization(id)
  if (!org) fail(404, 'NOT_FOUND', 'This organization does not exist.')
  if (org.status !== status) fail(409, 'INVALID_STATE', wrongState)
  return org
}

/** The HR Manager manages every account except CEO accounts (CEO_ONLY). */
function requireCeoFor(actor: User, role: Role) {
  if (role === 'CEO' && actor.role !== 'CEO') {
    fail(403, 'CEO_ONLY', 'Only the CEO can create or change CEO accounts.')
  }
}

/** Same check as the server: the role must be in the endpoint's access list. */
function requireAccess(user: User, name: EndpointName) {
  const { access } = ENDPOINTS[name]
  if (access !== 'PUBLIC' && !access.includes(user.role)) {
    fail(403, 'FORBIDDEN', 'Your role cannot do this.')
  }
}

function paginate<T>(items: T[], query: URLSearchParams): Paginated<T> {
  const page = Number(query.get('page') ?? 1)
  const pageSize = Number(query.get('pageSize') ?? 20)
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}

function audit(
  actor: User | null,
  action: string,
  objectType: string,
  objectLabel: string,
  objectId: string | null = null,
  /** The organization the event belongs to; by default the actor's. */
  orgId: string | null = actor?.orgId ?? null,
) {
  const event: AuditRecord = {
    id: newId('a'),
    actorId: actor?.id ?? null,
    actorName: actor?.name ?? null,
    action,
    objectType,
    objectId,
    objectLabel,
    createdAt: now(),
    orgId,
  }
  db.audit.unshift(event)
}

/** The organization of a user who must belong to one (everyone but the Super Admin). */
function orgOf(user: User): string {
  if (!user.orgId) fail(403, 'FORBIDDEN', 'Your role cannot do this.')
  return user.orgId
}

function organization(id: string | null) {
  return db.organizations.find((o) => o.id === id)
}

/** Users of a suspended organization cannot sign in or keep working. */
function requireOrganizationActive(user: User) {
  if (user.orgId && organization(user.orgId)?.status === 'SUSPENDED') {
    fail(
      403,
      'ORGANIZATION_SUSPENDED',
      "Your organization's access to OMIS is suspended. Contact the OMIS team.",
    )
  }
}

/** An organization with its number of accounts, as the Super Admin sees it. */
function platformView(org: OrganizationRecord): PlatformOrganization {
  return { ...org, userCount: db.users.filter((u) => u.orgId === org.id).length }
}

function notify(
  userId: string,
  type: (typeof db.notifications)[number]['type'],
  message: string,
  meetingId: string | null,
) {
  db.notifications.unshift({
    id: newId('n'),
    userId,
    type,
    message,
    meetingId,
    readAt: null,
    createdAt: now(),
  })
}

// ---------------------------------------------------------------- views

function userRef(id: string) {
  return { id, name: db.users.find((u) => u.id === id)?.name ?? 'Unknown user' }
}

function recordingOf(meetingId: string) {
  return db.recordings.find((r) => r.meetingId === meetingId) ?? null
}

function meetingView(m: MeetingRecord): Meeting {
  const rec = recordingOf(m.id)
  return {
    id: m.id,
    orgId: m.orgId,
    title: m.title,
    agenda: m.agenda,
    scheduledStart: m.scheduledStart,
    expectedMinutes: m.expectedMinutes,
    language: m.language,
    status: m.status,
    organizer: userRef(m.organizerId),
    participants: m.participantIds.map(userRef),
    joinLink: `/meetings/${m.id}/join`,
    startedAt: m.startedAt,
    endedAt: m.endedAt,
    recording: rec
      ? { id: rec.id, source: rec.source, status: rec.status, failedStage: rec.failedStage }
      : null,
    createdAt: m.createdAt,
  }
}

function taskView(t: TaskRecord): Task {
  return {
    ...t,
    meetingTitle: db.meetings.find((m) => m.id === t.meetingId)?.title ?? '',
    ownerName: t.ownerId ? userRef(t.ownerId).name : null,
  }
}

function statusView(rec: Recording): RecordingStatusResponse {
  return {
    recordingId: rec.id,
    meetingId: rec.meetingId,
    source: rec.source,
    status: rec.status,
    failedStage: rec.failedStage,
    errorMessage: rec.errorMessage,
    updatedAt: now(),
  }
}

// ---------------------------------------------------------------- permissions (Table 15)

function canView(user: User, m: MeetingRecord) {
  return (
    m.orgId === user.orgId &&
    (user.role === 'CEO' || m.organizerId === user.id || m.participantIds.includes(user.id))
  )
}

/** Organizer or CEO (BR-03). */
function canReview(user: User, m: MeetingRecord) {
  return m.orgId === user.orgId && (user.role === 'CEO' || m.organizerId === user.id)
}

function findMeeting(user: User, id: string): MeetingRecord {
  const m = db.meetings.find((x) => x.id === id && x.orgId === user.orgId)
  if (!m) fail(404, 'NOT_FOUND', 'This meeting does not exist.')
  if (!canView(user, m)) fail(403, 'NO_ACCESS', 'You do not have access to this meeting.')
  return m
}

function requireOrganizer(user: User, m: MeetingRecord) {
  if (m.organizerId !== user.id) {
    fail(403, 'ORGANIZER_ONLY', 'Only the organizer of this meeting can do this.')
  }
}

function findRecording(user: User, id: string) {
  const rec = db.recordings.find((r) => r.id === id)
  if (!rec) fail(404, 'NOT_FOUND', 'This recording does not exist.')
  return { rec, meeting: findMeeting(user, rec.meetingId) }
}

function findTask(user: User, id: string) {
  const t = db.tasks.find((x) => x.id === id && x.orgId === user.orgId)
  if (!t) fail(404, 'NOT_FOUND', 'This task does not exist.')
  const meeting = db.meetings.find((m) => m.id === t.meetingId)!
  return { t, meeting }
}

function requireReviewer(user: User, m: MeetingRecord) {
  if (!canReview(user, m)) {
    fail(403, 'NOT_REVIEWER', "Only the meeting's organizer or the CEO can review its tasks.")
  }
}

/** An owner must be an active user of the organization (BR-11). */
function requireActiveOwner(user: User, ownerId: string) {
  const owner = db.users.find((u) => u.id === ownerId && u.orgId === user.orgId)
  if (!owner || owner.status !== 'ACTIVE') {
    fail(400, 'OWNER_NOT_ACTIVE', 'Choose an active user of your organization as the owner.')
  }
  return owner
}

function addHistory(
  t: TaskRecord,
  user: User | null,
  action: TaskHistoryEntry['action'],
  oldValues: Record<string, unknown>,
  newValues: Record<string, unknown>,
) {
  db.history.push({
    id: newId('h'),
    taskId: t.id,
    userId: user?.id ?? null,
    userName: user?.name ?? null,
    action,
    oldValues,
    newValues,
    at: now(),
  })
  t.updatedAt = now()
}

/** Next processing stage (SRS Figure 3). Waits at Awaiting Speaker Mapping. */
function nextStatus(rec: Recording): ProcessingStatus {
  switch (rec.status) {
    case 'UPLOADED':
    case 'RECORDED':
      return 'QUEUED'
    case 'QUEUED':
      return 'TRANSCRIBING'
    case 'TRANSCRIBING':
      return rec.source === 'UPLOAD' ? 'DIARIZING' : 'ANALYZING'
    case 'DIARIZING':
      return 'AWAITING_SPEAKER_MAPPING'
    case 'ANALYZING':
      return 'READY'
    default:
      return rec.status
  }
}

function advance(rec: Recording) {
  if (!db.simulated.includes(rec.id)) return
  const before = rec.status
  rec.status = nextStatus(rec)
  const analysis = db.analyses[rec.meetingId]
  if (
    before === 'ANALYZING' &&
    rec.status === 'READY' &&
    analysis &&
    !mockSettings.failAnalysisRuns
  ) {
    // A finished run replaces the analysis with the next run, as the worker does.
    db.analyses[rec.meetingId] = {
      ...analysis,
      runNumber: analysis.runNumber + 1,
      createdAt: now(),
    }
  }
  if (
    rec.status !== before &&
    (rec.status === 'READY' || rec.status === 'AWAITING_SPEAKER_MAPPING')
  ) {
    const m = db.meetings.find((x) => x.id === rec.meetingId)
    if (m)
      notify(
        m.organizerId,
        'PROCESSING_FINISHED',
        'A recording has finished a processing step.',
        m.id,
      )
  }
}

// ---------------------------------------------------------------- routing

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function login(body: unknown) {
  const { email = '', password = '' } = (body ?? {}) as { email?: string; password?: string }
  const key = email.toLowerCase()
  const lock = db.failedLogins[key]
  if (lock?.lockedUntil && new Date(lock.lockedUntil) > new Date()) {
    fail(
      423,
      'ACCOUNT_LOCKED',
      'This account is locked for a few minutes after too many failed attempts.',
      {
        lockedUntil: lock.lockedUntil,
      },
    )
  }
  const user = db.users.find((candidate) => candidate.email.toLowerCase() === key)
  if (user?.status === 'DEACTIVATED' && password !== MOCK_WRONG_PASSWORD) {
    fail(403, 'ACCOUNT_INACTIVE', 'This account is not active. Contact your administrator.')
  }
  if (!user || !password || password === MOCK_WRONG_PASSWORD || user.status !== 'ACTIVE') {
    const entry = (db.failedLogins[key] ??= { count: 0, lockedUntil: null })
    entry.count += 1
    audit(null, 'login_failed', 'user', email)
    if (entry.count >= LOCK_AFTER_FAILURES) {
      entry.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString()
      entry.count = 0
      fail(
        423,
        'ACCOUNT_LOCKED',
        'This account is locked for 15 minutes after five failed attempts.',
        {
          lockedUntil: entry.lockedUntil,
        },
      )
    }
    // Same message whether the address or the password was wrong (FR-UM-03).
    fail(401, 'INVALID_CREDENTIALS', 'Incorrect e-mail or password.')
  }
  delete db.failedLogins[key]
  // The right password, but the platform Super Admin suspended the organization.
  requireOrganizationActive(user)
  user.lastLoginAt = now()
  audit(user, 'login_succeeded', 'user', '-')
  return tokensFor(user)
}

function passwordLinkFor(target: User) {
  return {
    link: `/reset-password?token=mock-reset-${target.id}`,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    // Mock mode has no e-mail service: the Super Admin passes the link on.
    emailSent: false,
  }
}

export async function handleMockRequest(
  method: string,
  fullPath: string,
  body: unknown,
  token: string | null,
): Promise<unknown> {
  if (mockSettings.delayMs > 0) await wait(mockSettings.delayMs)

  const [path, queryString = ''] = fullPath.split('?')
  const query = new URLSearchParams(queryString)
  const matched = matchEndpoint(method, path)
  if (!matched) fail(404, 'NOT_FOUND', `No endpoint ${method} ${path}`)
  const { name, params } = matched
  const id = params.id ?? ''

  // ---- Public endpoints
  switch (name) {
    case 'login':
      return login(body)

    case 'requestOrganizationAccess': {
      // EP-01: nothing is created but the request; the Super Admin decides.
      const input = body as OrganizationAccessRequest
      const email = (input.contactEmail ?? '').trim().toLowerCase()
      if (!input.organizationName?.trim() || !input.contactName?.trim() || !email) {
        fail(400, 'VALIDATION', 'Enter the organization, your name and your e-mail address.')
      }
      if (db.users.some((u) => u.email.toLowerCase() === email)) {
        fail(409, 'EMAIL_TAKEN', 'An account with this e-mail address already exists.')
      }
      if (
        db.organizations.some(
          (o) => o.status === 'PENDING' && o.contactEmail.toLowerCase() === email,
        )
      ) {
        fail(409, 'REQUEST_PENDING', 'A request from this e-mail address is already waiting.')
      }
      const request: OrganizationRecord = {
        id: newId('org'),
        name: input.organizationName.trim(),
        status: 'PENDING',
        contactName: input.contactName.trim(),
        contactEmail: input.contactEmail.trim(),
        message: input.message?.trim() || null,
        createdAt: now(),
        decidedAt: null,
        rejectionReason: null,
      }
      db.organizations.push(request)
      audit(null, 'organization_requested', 'organization', request.name, request.id, request.id)
      return { status: 'PENDING' }
    }

    case 'refresh': {
      const { refreshToken } = (body ?? {}) as { refreshToken?: string }
      const userId = refreshToken?.replace('mock-refresh-', '')
      const user = db.users.find((u) => u.id === userId && u.status === 'ACTIVE')
      if (!user) fail(401, 'UNAUTHORIZED', 'Your session has ended. Log in again.')
      return tokensFor(user)
    }

    case 'requestPasswordReset':
      // Neutral: the same answer whether or not the address exists (FR-UM-06).
      return undefined

    case 'confirmPasswordReset': {
      const input = body as { token?: string; password?: string }
      const target = db.users.find((u) => input.token === `mock-reset-${u.id}`)
      if (!target || db.usedResetTokens.includes(input.token ?? '')) {
        fail(400, 'LINK_INVALID', 'This link is no longer valid. Ask for a new one.')
      }
      const pw = input.password ?? ''
      if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
        fail(400, 'WEAK_PASSWORD', 'Use at least 8 characters with a letter and a digit.')
      }
      db.usedResetTokens.push(input.token!)
      if (target.status === 'INVITED') target.status = 'ACTIVE'
      return undefined
    }
  }

  // ---- Everything else needs a signed-in user with the right role
  const user = userFromToken(token)
  requireAccess(user, name)
  const orgUsers = () => db.users.filter((u) => u.orgId === user.orgId)

  switch (name) {
    case 'logout':
      return undefined

    // ---- Users and organization
    case 'listUsers':
      return paginate(orgUsers(), query)

    case 'createUser': {
      const input = body as CreateUserRequest
      // Accounts of an organization never get the platform role.
      if (!isRole(input.role) || input.role === 'SUPER_ADMIN') {
        fail(400, 'VALIDATION', 'Choose a role.')
      }
      requireCeoFor(user, input.role)
      if (db.users.some((u) => u.email.toLowerCase() === input.email.toLowerCase())) {
        fail(409, 'EMAIL_TAKEN', 'A user with this e-mail address already exists.')
      }
      const created: User = {
        id: newId('u'),
        orgId: orgOf(user),
        name: input.name,
        email: input.email,
        role: input.role,
        department: input.department ?? null,
        status: 'INVITED',
        createdAt: now(),
        lastLoginAt: null,
      }
      db.users.push(created)
      audit(user, 'user_invited', 'user', created.name, created.id)
      return { user: created, passwordLink: passwordLinkFor(created) }
    }

    case 'updateUser': {
      const target = orgUsers().find((u) => u.id === id)
      if (!target) fail(404, 'NOT_FOUND', 'This user does not exist.')
      const changes = body as UpdateUserRequest
      if (changes.role === 'SUPER_ADMIN') fail(400, 'VALIDATION', 'Choose a role.')
      if (target.id === user.id && (changes.role || changes.status)) {
        fail(400, 'OWN_ACCOUNT', 'You cannot change your own role or deactivate yourself.')
      }
      // Only the CEO touches CEO accounts or makes someone CEO. With the rule
      // above, the CEO doing it stays, so an organization always keeps a CEO.
      requireCeoFor(user, target.role)
      if (changes.role) requireCeoFor(user, changes.role)
      if (changes.role && changes.role !== target.role) {
        audit(user, 'role_changed', 'user', target.name, target.id)
      }
      if (changes.status && changes.status !== target.status) {
        if (target.status === 'INVITED' && changes.status === 'ACTIVE') {
          fail(400, 'INVITATION_PENDING', 'This user becomes active after setting a password.')
        }
        audit(
          user,
          changes.status === 'DEACTIVATED' ? 'user_deactivated' : 'user_reactivated',
          'user',
          target.name,
          target.id,
        )
      }
      return Object.assign(target, changes)
    }

    case 'issuePasswordLink': {
      const target = orgUsers().find((u) => u.id === id)
      if (!target) fail(404, 'NOT_FOUND', 'This user does not exist.')
      requireCeoFor(user, target.role)
      audit(user, 'password_link_issued', 'user', target.name, target.id)
      return passwordLinkFor(target)
    }

    case 'userDirectory':
      return orgUsers()
        .filter((u) => u.status === 'ACTIVE')
        .map(({ id: userId, name: userName, role, department }) => ({
          id: userId,
          name: userName,
          role,
          department,
        }))

    case 'getProfile':
      return profileOf(user)

    case 'updateProfile': {
      const input = body as UpdateProfileRequest
      if (input.newPassword) {
        if (!input.currentPassword) {
          fail(400, 'CURRENT_PASSWORD_REQUIRED', 'Enter your current password to set a new one.')
        }
        // Like the login mock: any current password works except this one.
        if (input.currentPassword === MOCK_WRONG_PASSWORD) {
          fail(400, 'WRONG_PASSWORD', 'Current password is incorrect.')
        }
        audit(user, 'password_changed', 'user', user.name, user.id)
      }
      if (input.name !== undefined) user.name = input.name
      if (input.department !== undefined) user.department = input.department
      return profileOf(user)
    }

    case 'getSettings':
      return db.settings

    case 'updateSettings': {
      const input = body as OrgSettings
      if (
        !Number.isInteger(input.retentionDays) ||
        input.retentionDays < 0 ||
        input.retentionDays > RETENTION_MAX_DAYS
      ) {
        fail(400, 'VALIDATION', 'Retention must be a whole number of days from 0 to 365.')
      }
      if (!input.organizationName.trim()) fail(400, 'VALIDATION', 'Organization name is required.')
      if (input.retentionDays !== db.settings.retentionDays) {
        audit(user, 'settings_changed', 'organization', 'Retention')
      }
      db.settings = input
      const org = organization(user.orgId)
      if (org) org.name = input.organizationName.trim()
      return input
    }

    case 'listAuditEvents': {
      // The CEO sees the audit log of their own organization only.
      const own = db.audit.filter((e) => e.orgId === user.orgId && auditMatches(e, query))
      return paginate(
        own.map((record): AuditEvent => withoutOrg(record)),
        query,
      )
    }

    // ---- Platform, Super Admin only (EP-43 to EP-48)
    case 'listOrganizations': {
      const status = query.get('status')
      const q = (query.get('q') ?? '').trim().toLowerCase()
      const found = db.organizations
        .filter(
          (o) =>
            (!status || o.status === status) &&
            (!q ||
              [o.name, o.contactName, o.contactEmail].some((t) => t.toLowerCase().includes(q))),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return paginate(found.map(platformView), query)
    }

    case 'approveOrganization': {
      const org = findOrganization(
        id,
        'PENDING',
        'Only a request waiting for approval can be approved.',
      )
      if (db.users.some((u) => u.email.toLowerCase() === org.contactEmail.toLowerCase())) {
        fail(409, 'EMAIL_TAKEN', 'An account with the contact e-mail address already exists.')
      }
      org.status = 'ACTIVE'
      org.decidedAt = now()
      // The first account: the contact person becomes the organization's CEO.
      const ceo: User = {
        id: newId('u'),
        orgId: org.id,
        name: org.contactName,
        email: org.contactEmail,
        role: 'CEO',
        department: null,
        status: 'INVITED',
        createdAt: now(),
        lastLoginAt: null,
      }
      db.users.push(ceo)
      audit(user, 'organization_approved', 'organization', org.name, org.id, org.id)
      return {
        organization: platformView(org),
        firstAccount: ceo,
        passwordLink: passwordLinkFor(ceo),
      }
    }

    case 'rejectOrganization': {
      const org = findOrganization(
        id,
        'PENDING',
        'Only a request waiting for approval can be rejected.',
      )
      const input = (body ?? {}) as RejectOrganizationRequest
      org.status = 'REJECTED'
      org.decidedAt = now()
      org.rejectionReason = input.reason?.trim() || null
      audit(user, 'organization_rejected', 'organization', org.name, org.id, org.id)
      return platformView(org)
    }

    case 'suspendOrganization': {
      const org = findOrganization(id, 'ACTIVE', 'Only an active organization can be suspended.')
      org.status = 'SUSPENDED'
      audit(user, 'organization_suspended', 'organization', org.name, org.id, org.id)
      return platformView(org)
    }

    case 'reactivateOrganization': {
      const org = findOrganization(
        id,
        'SUSPENDED',
        'Only a suspended organization can be reactivated.',
      )
      org.status = 'ACTIVE'
      audit(user, 'organization_reactivated', 'organization', org.name, org.id, org.id)
      return platformView(org)
    }

    case 'issueFirstAccountLink': {
      const org = findOrganization(id, 'ACTIVE', 'The organization is not active.')
      // The first account is the earliest CEO account of the organization.
      const first = db.users
        .filter((u) => u.orgId === org.id && u.role === 'CEO')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
      if (!first) fail(404, 'NOT_FOUND', 'This organization has no CEO account.')
      audit(user, 'password_link_issued', 'user', first.name, first.id, org.id)
      return passwordLinkFor(first)
    }

    case 'listPlatformAuditEvents': {
      const orgId = query.get('organizationId')
      const events = db.audit.filter((e) => (!orgId || e.orgId === orgId) && auditMatches(e, query))
      return paginate(
        events.map(({ orgId: eventOrg, ...event }): PlatformAuditEvent => ({
          ...event,
          organizationId: eventOrg,
          organizationName: organization(eventOrg)?.name ?? null,
        })),
        query,
      )
    }

    // ---- Meetings
    case 'scheduleMeeting': {
      const input = body as ScheduleMeetingRequest
      if (!input.title?.trim()) fail(400, 'VALIDATION', 'Enter a title.')
      if (new Date(input.scheduledStart).getTime() < Date.now()) {
        fail(400, 'PAST_DATE', 'Choose a date and time in the future.')
      }
      const others = checkParticipants(orgUsers(), user.id, input.participantIds)
      const created: MeetingRecord = {
        id: newId('m'),
        orgId: orgOf(user),
        title: input.title.trim(),
        agenda: input.agenda ?? '',
        scheduledStart: input.scheduledStart,
        expectedMinutes: input.expectedMinutes,
        language: input.language,
        status: 'SCHEDULED',
        organizerId: user.id,
        participantIds: [user.id, ...others],
        startedAt: null,
        endedAt: null,
        createdAt: now(),
      }
      db.meetings.push(created)
      for (const pid of others)
        notify(pid, 'MEETING_SCHEDULED', 'You were invited to a meeting.', created.id)
      return meetingView(created)
    }

    case 'listMeetings': {
      const status = query.get('status')
      const q = (query.get('q') ?? '').toLowerCase()
      const from = query.get('from')
      const to = query.get('to')
      const visible = db.meetings
        .filter((m) => canView(user, m))
        .filter(
          (m) =>
            (!status || m.status === status) &&
            (!q || m.title.toLowerCase().includes(q)) &&
            (!from || new Date(m.scheduledStart) >= new Date(from)) &&
            (!to || new Date(m.scheduledStart) < new Date(to)),
        )
        .sort((a, b) => b.scheduledStart.localeCompare(a.scheduledStart))
      return paginate(visible.map(meetingView), query)
    }

    case 'getMeeting':
      return meetingView(findMeeting(user, id))

    case 'updateMeeting': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      const changes = body as UpdateMeetingRequest
      const started = m.status !== 'SCHEDULED' || !!recordingOf(m.id)
      if (started) {
        const allowed = new Set([
          'title',
          'agenda',
          ...(recordingOf(m.id)?.source === 'UPLOAD' ? ['participantIds'] : []),
        ])
        const blocked = Object.keys(changes).filter((key) => !allowed.has(key))
        if (blocked.length) {
          fail(
            400,
            'INVALID_STATE',
            'After a meeting has started only the title and agenda can change.',
          )
        }
      } else if (
        changes.scheduledStart &&
        new Date(changes.scheduledStart).getTime() < Date.now()
      ) {
        fail(400, 'PAST_DATE', 'Choose a date and time in the future.')
      }
      const others = changes.participantIds
        ? checkParticipants(orgUsers(), m.organizerId, changes.participantIds)
        : null
      Object.assign(m, changes)
      if (others) m.participantIds = [m.organizerId, ...others]
      for (const pid of m.participantIds)
        if (pid !== user.id)
          notify(pid, 'MEETING_CHANGED', 'A meeting you are invited to was changed.', m.id)
      return meetingView(m)
    }

    case 'cancelMeeting': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      if (m.status === 'IN_PROGRESS') {
        fail(
          400,
          'INVALID_STATE',
          'This meeting is live. End it from the meeting room instead of cancelling it.',
        )
      }
      if (m.status === 'CANCELLED') fail(400, 'INVALID_STATE', 'This meeting is already cancelled.')
      if (m.status === 'ENDED' || recordingOf(m.id)) {
        fail(
          400,
          'INVALID_STATE',
          'This meeting has already taken place, so it cannot be cancelled.',
        )
      }
      m.status = 'CANCELLED'
      for (const pid of m.participantIds)
        if (pid !== user.id)
          notify(pid, 'MEETING_CANCELLED', 'A meeting you were invited to was cancelled.', m.id)
      return meetingView(m)
    }

    case 'deleteMeeting': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      const active = db.tasks.filter(
        (t) => t.meetingId === m.id && (t.status === 'APPROVED' || t.status === 'IN_PROGRESS'),
      )
      if (active.length) {
        fail(
          409,
          'HAS_ACTIVE_TASKS',
          'This meeting has approved or in-progress tasks, so it cannot be deleted.',
          {
            taskIds: active.map((t) => t.id),
          },
        )
      }
      db.meetings = db.meetings.filter((x) => x.id !== m.id)
      db.recordings = db.recordings.filter((r) => r.meetingId !== m.id)
      db.tasks = db.tasks.filter((t) => t.meetingId !== m.id)
      audit(user, 'meeting_deleted', 'meeting', m.title, m.id)
      return undefined
    }

    // ---- Recordings
    case 'createUpload': {
      // EP-17 (UC-10): a meeting held outside OMIS, with its recording.
      const input = body as CreateUploadRequest
      if (input.consentConfirmed !== true) {
        fail(
          400,
          'CONSENT_REQUIRED',
          'Confirm that all participants were told about the recording.',
        )
      }
      if (!input.title?.trim()) fail(400, 'VALIDATION', 'Enter a title.')
      if (!input.heldAt || Number.isNaN(Date.parse(input.heldAt))) {
        fail(400, 'VALIDATION', 'Enter when the meeting took place.')
      }
      if (Date.parse(input.heldAt) > Date.now()) {
        fail(400, 'FUTURE_DATE', 'The meeting must already have taken place.')
      }
      if (!(RECORDING_FORMATS as readonly string[]).includes(input.format)) {
        fail(400, 'UNSUPPORTED_FORMAT', 'Use an MP3, WAV, M4A, OGG or WebM file.')
      }
      if (input.sizeBytes > MAX_UPLOAD_BYTES) {
        fail(413, 'FILE_TOO_LARGE', 'The file is larger than 500 MB.')
      }
      // Other participants are optional: voices of people without an account map to Unknown.
      const others = input.participantIds?.some((pid) => pid !== user.id)
        ? checkParticipants(orgUsers(), user.id, input.participantIds)
        : []
      const session: UploadSessionRecord = {
        recordingId: newId('r'),
        meetingId: newId('m'),
        uploaderId: user.id,
        orgId: orgOf(user),
        meeting: {
          title: input.title.trim(),
          heldAt: input.heldAt,
          language: input.language,
          agenda: input.agenda ?? '',
          participantIds: [user.id, ...others],
        },
        fileName: input.fileName,
        sizeBytes: input.sizeBytes,
        format: input.format,
        totalChunks: Math.max(1, Math.ceil(input.sizeBytes / CHUNK_SIZE)),
        received: [],
      }
      db.uploads.push(session)
      return {
        meetingId: session.meetingId,
        recordingId: session.recordingId,
        chunkSizeBytes: CHUNK_SIZE,
        totalChunks: session.totalChunks,
      }
    }

    case 'uploadChunk': {
      const session = uploadOf(user, id)
      const n = Number(params.n)
      if (!Number.isInteger(n) || n < 0 || n >= session.totalChunks)
        fail(400, 'VALIDATION', 'Wrong chunk number.')
      if (!session.received.includes(n)) session.received.push(n)
      return undefined
    }

    case 'completeUpload': {
      const session = uploadOf(user, id)
      const missingChunks = Array.from({ length: session.totalChunks }, (_, n) => n).filter(
        (n) => !session.received.includes(n),
      )
      if (missingChunks.length) {
        fail(400, 'INCOMPLETE_UPLOAD', 'The upload is incomplete. Try again.', { missingChunks })
      }
      // Only now is the meeting created: it took place, so it is already ended.
      const m: MeetingRecord = {
        id: session.meetingId,
        orgId: session.orgId,
        title: session.meeting.title,
        agenda: session.meeting.agenda ?? '',
        scheduledStart: session.meeting.heldAt,
        expectedMinutes: 60,
        language: session.meeting.language,
        status: 'ENDED',
        organizerId: session.uploaderId,
        participantIds: session.meeting.participantIds,
        startedAt: session.meeting.heldAt,
        endedAt: session.meeting.heldAt,
        createdAt: now(),
      }
      db.meetings.push(m)
      const rec: Recording = {
        id: session.recordingId,
        meetingId: m.id,
        source: 'UPLOAD',
        status: 'QUEUED',
        failedStage: null,
        errorMessage: null,
        originalName: session.fileName,
        format: session.format,
        sizeBytes: session.sizeBytes,
        durationSeconds: null,
        consentConfirmedAt: now(),
        incomplete: false,
        fileDeleted: false,
        createdAt: now(),
      }
      db.recordings.push(rec)
      db.simulated.push(rec.id)
      db.uploads = db.uploads.filter((s) => s !== session)
      audit(user, 'recording_uploaded', 'meeting', m.title, m.id)
      return statusView(rec)
    }

    case 'getRecordingStatus': {
      const { rec } = findRecording(user, id)
      const view = statusView(rec)
      advance(rec)
      return view
    }

    case 'retryRecording': {
      const { rec, meeting } = findRecording(user, id)
      requireOrganizer(user, meeting)
      if (rec.status !== 'FAILED')
        fail(400, 'INVALID_STATE', 'Only a failed recording can be retried.')
      rec.status = 'QUEUED'
      rec.failedStage = null
      rec.errorMessage = null
      if (!db.simulated.includes(rec.id)) db.simulated.push(rec.id)
      return statusView(rec)
    }

    case 'deleteRecordingFile': {
      const { rec, meeting } = findRecording(user, id)
      requireOrganizer(user, meeting)
      rec.fileDeleted = true
      audit(user, 'recording_deleted', 'meeting', meeting.title, meeting.id)
      return undefined
    }

    case 'getPlaybackUrl': {
      const { rec } = findRecording(user, id)
      if (rec.fileDeleted)
        fail(410, 'FILE_DELETED', 'Playback is not available: the recording was deleted.')
      return {
        // A tone clip built from the transcript timings (see demoAudio.ts).
        url: demoAudioUrl(rec.id, db.transcripts[rec.meetingId] ?? []),
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }
    }

    // ---- Transcript and analysis
    case 'getTranscript': {
      const m = findMeeting(user, id)
      // Like the server (B-03): no transcript yet is an empty list, not an error.
      const segments = db.transcripts[m.id] ?? []
      const mapping = db.mappings[m.id] ?? {}
      const confirmed = recordingOf(m.id)?.status !== 'AWAITING_SPEAKER_MAPPING'
      return paginate(
        segments.map((s) =>
          s.speakerLabel && s.speakerLabel in mapping
            ? {
                ...s,
                speakerUserId: mapping[s.speakerLabel],
                speakerConfirmed: confirmed && mapping[s.speakerLabel] !== undefined,
              }
            : s,
        ),
        query,
      )
    }

    case 'listSpeakers': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      if (recordingOf(m.id)?.source !== 'UPLOAD') {
        fail(400, 'INVALID_STATE', 'Speaker labels exist only for uploaded recordings.')
      }
      const segments = db.transcripts[m.id] ?? []
      const mapping = db.mappings[m.id] ?? {}
      const labels = [
        ...new Set(segments.map((s) => s.speakerLabel).filter((l): l is string => !!l)),
      ]
      return labels.map((label) => {
        const own = segments.filter((s) => s.speakerLabel === label)
        return {
          label,
          speechSeconds: Math.round(own.reduce((sum, s) => sum + (s.endMs - s.startMs), 0) / 1000),
          sampleSegmentIds: own.slice(0, 3).map((s) => s.id),
          userId: mapping[label] ?? null,
          confirmed: label in mapping,
        }
      })
    }

    case 'saveSpeakerMapping': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      const rec = recordingOf(m.id)
      // The same codes and order as the B-03 server (transcript_service.py).
      if (rec?.source !== 'UPLOAD') {
        fail(400, 'INVALID_STATE', 'Speaker labels exist only for uploaded recordings.')
      }
      if (rec.status !== 'AWAITING_SPEAKER_MAPPING' && rec.status !== 'READY') {
        fail(
          400,
          'INVALID_STATE',
          'The speakers can be mapped only after the transcript is ready and while no processing is running.',
        )
      }
      const input = body as SpeakerMappingRequest
      if (!input.skip) {
        const known = new Set((db.transcripts[m.id] ?? []).map((s) => s.speakerLabel))
        const labels = input.mappings.map((x) => x.label)
        if (new Set(labels).size !== labels.length || labels.some((l) => !known.has(l))) {
          fail(
            400,
            'INVALID_MAPPING',
            "Each speaker label must be one of this recording's, given once.",
          )
        }
        for (const mapping of input.mappings) {
          if (mapping.userId && !m.participantIds.includes(mapping.userId)) {
            fail(
              400,
              'INVALID_PARTICIPANT',
              'A speaker can be mapped only to a participant of this meeting.',
            )
          }
        }
        db.mappings[m.id] = Object.fromEntries(input.mappings.map((x) => [x.label, x.userId]))
      }
      rec.status = 'ANALYZING'
      if (!db.simulated.includes(rec.id)) db.simulated.push(rec.id)
      return statusView(rec)
    }

    case 'getAnalysis': {
      const m = findMeeting(user, id)
      const analysis = db.analyses[m.id]
      if (!analysis) fail(404, 'NOT_READY', 'The analysis is not ready yet.')
      return analysis
    }

    case 'rerunAnalysis': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      const rec = recordingOf(m.id)
      if (rec?.status !== 'READY')
        fail(400, 'INVALID_STATE', 'The analysis can run again once the meeting is Ready.')
      rec.status = 'ANALYZING'
      if (!db.simulated.includes(rec.id)) db.simulated.push(rec.id)
      return statusView(rec)
    }

    // ---- Tasks
    case 'listMeetingTasks': {
      const m = findMeeting(user, id)
      const reviewer = canReview(user, m)
      return db.tasks
        .filter(
          (t) =>
            t.meetingId === m.id &&
            (reviewer || ['APPROVED', 'IN_PROGRESS', 'COMPLETED'].includes(t.status)),
        )
        .map(taskView)
    }

    case 'reviewQueue':
      return db.tasks
        .filter((t) => t.status === 'SUGGESTED')
        .filter((t) => {
          const m = db.meetings.find((x) => x.id === t.meetingId)
          return !!m && canReview(user, m)
        })
        .map(taskView)

    case 'editTask': {
      const { t, meeting } = findTask(user, id)
      requireReviewer(user, meeting)
      if (t.status !== 'SUGGESTED')
        fail(400, 'INVALID_STATE', 'Only suggested tasks can be edited.')
      const changes = body as EditTaskRequest
      if (changes.ownerId) requireActiveOwner(user, changes.ownerId)
      const old = Object.fromEntries(Object.keys(changes).map((k) => [k, t[k as keyof TaskRecord]]))
      Object.assign(t, changes)
      if (changes.ownerId) t.ownerNeeded = false
      addHistory(t, user, 'EDITED', old, { ...changes })
      return taskView(t)
    }

    case 'approveTask': {
      const { t, meeting } = findTask(user, id)
      requireReviewer(user, meeting)
      if (t.status !== 'SUGGESTED')
        fail(400, 'INVALID_TRANSITION', 'Only suggested tasks can be approved.')
      const changes = (body ?? {}) as ApproveTaskRequest
      const ownerId = changes.ownerId !== undefined ? changes.ownerId : t.ownerId
      if (!ownerId) fail(400, 'OWNER_REQUIRED', 'Select an owner before approving.')
      requireActiveOwner(user, ownerId)
      Object.assign(t, changes, { ownerId, ownerNeeded: false, status: 'APPROVED' as TaskStatus })
      addHistory(t, user, 'APPROVED', { status: 'SUGGESTED' }, { status: 'APPROVED', ownerId })
      audit(user, 'task_approved', 'task', t.title, t.id)
      notify(ownerId, 'TASK_APPROVED', 'A task was assigned to you.', t.meetingId)
      return taskView(t)
    }

    case 'approveTasksBatch': {
      const { taskIds } = body as { taskIds: string[] }
      const approved: Task[] = []
      const skipped: { taskId: string; reason: string }[] = []
      // Like the server: each id once; a task that cannot be approved is skipped
      // with the reason, whether it is unknown, not reviewable or has no owner.
      for (const taskId of [...new Set(taskIds)]) {
        const t = db.tasks.find((x) => x.id === taskId && x.orgId === user.orgId)
        const meeting = t && db.meetings.find((m) => m.id === t.meetingId)
        const owner = t?.ownerId ? db.users.find((u) => u.id === t.ownerId) : undefined
        if (!t || !meeting || !canReview(user, meeting) || t.status !== 'SUGGESTED') {
          skipped.push({ taskId, reason: 'Not a suggested task you can review.' })
        } else if (!t.ownerId) {
          skipped.push({ taskId, reason: 'No owner selected.' })
        } else if (owner?.status !== 'ACTIVE') {
          skipped.push({ taskId, reason: 'The owner is not an active user.' })
        } else {
          t.status = 'APPROVED'
          addHistory(t, user, 'APPROVED', { status: 'SUGGESTED' }, { status: 'APPROVED' })
          notify(t.ownerId, 'TASK_APPROVED', 'A task was assigned to you.', t.meetingId)
          approved.push(taskView(t))
        }
      }
      return { approved, skipped }
    }

    case 'rejectTask': {
      const { t, meeting } = findTask(user, id)
      requireReviewer(user, meeting)
      if (t.status !== 'SUGGESTED')
        fail(400, 'INVALID_TRANSITION', 'Only suggested tasks can be rejected.')
      t.status = 'REJECTED'
      t.rejectReason = ((body ?? {}) as { reason?: string }).reason?.trim() || null
      addHistory(
        t,
        user,
        'REJECTED',
        { status: 'SUGGESTED' },
        { status: 'REJECTED', reason: t.rejectReason },
      )
      audit(user, 'task_rejected', 'task', t.title, t.id)
      return taskView(t)
    }

    case 'reassignTask': {
      const { t, meeting } = findTask(user, id)
      requireReviewer(user, meeting)
      if (t.status !== 'APPROVED' && t.status !== 'IN_PROGRESS') {
        fail(400, 'INVALID_STATE', 'Only approved or in-progress tasks can be reassigned.')
      }
      const { ownerId } = body as { ownerId: string }
      requireActiveOwner(user, ownerId)
      const old = t.ownerId
      t.ownerId = ownerId
      addHistory(t, user, 'REASSIGNED', { ownerId: old }, { ownerId })
      notify(ownerId, 'TASK_APPROVED', 'A task was assigned to you.', t.meetingId)
      return taskView(t)
    }

    case 'addManualTask': {
      const m = findMeeting(user, id)
      requireReviewer(user, m)
      const input = body as CreateTaskRequest
      if (!input.title?.trim()) fail(422, 'VALIDATION_ERROR', 'Enter a title.')
      requireActiveOwner(user, input.ownerId)
      const t: TaskRecord = {
        id: newId('t'),
        orgId: orgOf(user),
        meetingId: m.id,
        title: input.title.trim(),
        description: input.description ?? '',
        ownerId: input.ownerId,
        suggestedOwnerId: null,
        ownerReason: null,
        ownerCandidates: [],
        ownerNeeded: false,
        dueDate: input.dueDate ?? null,
        status: 'APPROVED',
        origin: 'MANUAL',
        rejectReason: null,
        sourceSegmentIds: [],
        createdAt: now(),
        updatedAt: now(),
      }
      db.tasks.push(t)
      addHistory(t, user, 'CREATED', {}, { status: 'APPROVED', origin: 'MANUAL' })
      notify(input.ownerId, 'TASK_APPROVED', 'A task was assigned to you.', m.id)
      return taskView(t)
    }

    case 'myTasks': {
      const status = query.get('status')
      // As the server: at most 100 tasks per page.
      if (Number(query.get('pageSize')) > 100) {
        fail(422, 'VALIDATION_ERROR', 'Input should be less than or equal to 100')
      }
      // Suggested and rejected tasks never reach the assignee (BR-02).
      return paginate(
        db.tasks
          .filter((t) => t.orgId === user.orgId && t.ownerId === user.id)
          .filter((t) => ['APPROVED', 'IN_PROGRESS', 'COMPLETED'].includes(t.status))
          .filter((t) => !status || t.status === status)
          .map(taskView),
        query,
      )
    }

    case 'updateTaskStatus': {
      const { t } = findTask(user, id)
      if (t.ownerId !== user.id)
        fail(403, 'NOT_ASSIGNEE', 'Only the person the task is assigned to can change its status.')
      const next = (body as { status?: TaskStatus } | undefined)?.status
      if (t.status === 'SUGGESTED' || !next || !canTransition(t.status, next)) {
        fail(400, 'INVALID_TRANSITION', `A task cannot move from ${t.status} to ${next}.`)
      }
      const old = t.status
      t.status = next
      addHistory(t, user, 'STATUS_CHANGED', { status: old }, { status: next })
      return taskView(t)
    }

    case 'taskHistory': {
      const { t, meeting } = findTask(user, id)
      if (!canReview(user, meeting) && t.ownerId !== user.id) {
        fail(403, 'FORBIDDEN', 'Only the reviewers and the assignee can see this history.')
      }
      return db.history.filter((h) => h.taskId === t.id)
    }

    // ---- Dashboard, search, notifications
    case 'getDashboard': {
      const days = Number(query.get('days') ?? 30)
      if (![7, 30, 90].includes(days)) fail(422, 'VALIDATION_ERROR', 'Choose 7, 30 or 90 days.')
      const dashboard = buildDashboard(
        user,
        {
          users: orgUsers(),
          meetings: db.meetings.filter((m) => m.orgId === user.orgId),
          recordings: db.recordings,
          tasks: db.tasks.filter((t) => t.orgId === user.orgId).map(taskView),
          analyses: db.analyses,
          attendance: db.attendance,
          transcripts: db.transcripts,
          canView: (m) => canView(user, m),
          canReview: (m) => canReview(user, m),
          meetingView,
        },
        {
          days: days as 7 | 30 | 90,
          from: query.get('from') ?? undefined,
          to: query.get('to') ?? undefined,
        },
      )
      // One widget only (FR-DB-07): the role's own widgets, nothing else.
      const widget = query.get('widget')
      if (!widget) return dashboard
      if (!(widget in dashboard) || widget === 'kind') {
        fail(400, 'UNKNOWN_WIDGET', 'This widget is not on your dashboard.')
      }
      if (mockSettings.failWidgets.includes(widget)) {
        fail(500, 'SERVER_ERROR', 'This part of the dashboard could not be loaded.')
      }
      return { kind: dashboard.kind, [widget]: dashboard[widget as keyof typeof dashboard] }
    }

    case 'search': {
      const q = (query.get('q') ?? '').trim().toLowerCase()
      if (q.length < 2) fail(400, 'QUERY_TOO_SHORT', 'Enter at least two characters.')
      // As the server: every word typed must be in the record, in any order.
      const words = q.split(/\s+/)
      const type = query.get('type')
      const from = query.get('from')
      const to = query.get('to')
      const participantId = query.get('participantId')
      const inRange = (m: MeetingRecord) =>
        (!from || new Date(m.scheduledStart) >= new Date(from)) &&
        (!to || new Date(m.scheduledStart) < new Date(to))
      // FR-OM-05: only meetings this person organized or was invited to.
      const withParticipant = (m: MeetingRecord) =>
        !participantId ||
        m.organizerId === participantId ||
        m.participantIds.includes(participantId)
      const results: SearchResult[] = []
      const visible = db.meetings.filter(
        (x) => canView(user, x) && inRange(x) && withParticipant(x),
      )
      for (const m of visible) {
        const base = { meetingId: m.id, meetingTitle: m.title, meetingDate: m.scheduledStart }
        const add = (t: SearchResultType, itemId: string, text: string) => {
          const lower = text.toLowerCase()
          if (words.every((w) => lower.includes(w)) && (!type || type === t)) {
            results.push({ type: t, id: itemId, excerpt: text.slice(0, 160), ...base })
          }
        }
        const analysis = db.analyses[m.id]
        add('MEETING', m.id, [m.title, m.agenda, analysis?.summary].filter(Boolean).join('. '))
        analysis?.decisions.forEach((d) => add('DECISION', d.id, d.statement))
        analysis?.risks.forEach((r) => add('RISK', r.id, r.description))
        db.tasks
          .filter(
            (t) => t.meetingId === m.id && t.status !== 'SUGGESTED' && t.status !== 'REJECTED',
          )
          .forEach((t) => add('TASK', t.id, `${t.title}. ${t.description}`))
        ;(db.transcripts[m.id] ?? []).forEach((s) => add('TRANSCRIPT', s.id, s.text))
      }
      // The server orders by relevance, then newest meeting first; the mock has no
      // relevance score, so it keeps the date order. At most 50 results (FR-OM-03).
      results.sort((a, b) => b.meetingDate.localeCompare(a.meetingDate))
      return results.slice(0, 50)
    }

    case 'listNotifications': {
      // As the server: the newest 50, and the unread count over all of them.
      const own = db.notifications
        .filter((n) => n.userId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      const items = own.slice(0, 50).map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        meetingId: n.meetingId,
        readAt: n.readAt,
        createdAt: n.createdAt,
      }))
      return { items, unreadCount: own.filter((n) => !n.readAt).length }
    }

    case 'markNotificationRead': {
      const n = db.notifications.find((x) => x.id === id && x.userId === user.id)
      if (!n) fail(404, 'NOT_FOUND', 'This notification does not exist.')
      n.readAt ??= now()
      return undefined
    }

    case 'markAllNotificationsRead':
      for (const n of db.notifications) if (n.userId === user.id) n.readAt ??= now()
      return undefined

    // ---- Live meetings
    case 'startMeeting': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      if (!(body as { noticeAcknowledged?: boolean })?.noticeAcknowledged) {
        fail(400, 'NOTICE_REQUIRED', 'Acknowledge the recording notice first.')
      }
      if (m.status !== 'SCHEDULED')
        fail(400, 'INVALID_STATE', 'Only a scheduled meeting can be started.')
      // FR-MM-16, as the server: at or after the scheduled time, never earlier.
      if (new Date(m.scheduledStart).getTime() > Date.now()) {
        fail(400, 'TOO_EARLY', 'This meeting can be started at its scheduled time.')
      }
      m.status = 'IN_PROGRESS'
      m.startedAt = now()
      db.attendance.push({
        meetingId: m.id,
        userId: user.id,
        noticeAckAt: now(),
        firstJoinedAt: now(),
        lastLeftAt: null,
        muted: false,
        listener: false,
      })
      return {
        token: `mock-join-${m.id}-${user.id}`,
        serverUrl: 'wss://rtc.omis.test',
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        listener: false,
      }
    }

    case 'issueJoinToken': {
      const m = findMeeting(user, id)
      if (!m.participantIds.includes(user.id)) {
        fail(403, 'NOT_INVITED', 'You are not invited to this meeting.')
      }
      if (m.status === 'SCHEDULED')
        fail(
          409,
          'NOT_STARTED',
          'This meeting has not started yet. Try again when the host starts it.',
        )
      if (m.status === 'ENDED') fail(409, 'MEETING_ENDED', 'This meeting has ended.')
      if (m.status === 'CANCELLED') fail(409, 'MEETING_CANCELLED', 'This meeting was cancelled.')
      const input = body as { noticeAcknowledged?: boolean; listener?: boolean }
      if (!input?.noticeAcknowledged)
        fail(400, 'NOTICE_REQUIRED', 'Acknowledge the recording notice first.')
      const present = db.attendance.filter(
        (a) => a.meetingId === m.id && a.firstJoinedAt && !a.lastLeftAt,
      )
      const already = present.find((a) => a.userId === user.id)
      if (!already && present.length >= MAX_LIVE_PARTICIPANTS)
        fail(409, 'MEETING_FULL', 'This meeting is full (10 people).')
      if (already) {
        already.listener = !!input.listener
      } else {
        const earlier = db.attendance.find((a) => a.meetingId === m.id && a.userId === user.id)
        if (earlier) {
          earlier.lastLeftAt = null
          earlier.listener = !!input.listener
        } else {
          db.attendance.push({
            meetingId: m.id,
            userId: user.id,
            noticeAckAt: now(),
            firstJoinedAt: now(),
            lastLeftAt: null,
            muted: false,
            listener: !!input.listener,
          })
        }
      }
      return {
        token: `mock-join-${m.id}-${user.id}`,
        serverUrl: 'wss://rtc.omis.test',
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        listener: !!input.listener,
      }
    }

    case 'endMeeting': {
      const m = findMeeting(user, id)
      requireOrganizer(user, m)
      if (m.status !== 'IN_PROGRESS')
        fail(400, 'INVALID_STATE', 'Only a live meeting can be ended.')
      m.status = 'ENDED'
      m.endedAt = now()
      for (const a of db.attendance) if (a.meetingId === m.id && !a.lastLeftAt) a.lastLeftAt = now()
      const rec: Recording = {
        id: newId('r'),
        meetingId: m.id,
        source: 'LIVE',
        status: 'RECORDED',
        failedStage: null,
        errorMessage: null,
        originalName: null,
        format: null,
        sizeBytes: null,
        durationSeconds: m.startedAt
          ? Math.round((Date.now() - new Date(m.startedAt).getTime()) / 1000)
          : null,
        consentConfirmedAt: null,
        incomplete: false,
        fileDeleted: false,
        createdAt: now(),
      }
      db.recordings.push(rec)
      db.simulated.push(rec.id)
      return statusView(rec)
    }

    case 'getRoomState': {
      const m = findMeeting(user, id)
      const present = db.attendance.filter(
        (a) => a.meetingId === m.id && a.firstJoinedAt && !a.lastLeftAt,
      )
      return {
        meetingId: m.id,
        status: m.status,
        startedAt: m.startedAt,
        participants: present.map((a, index) => ({
          user: userRef(a.userId),
          muted: a.muted || a.listener,
          speaking: index === 0 && !a.muted,
          listener: a.listener,
          joinedAt: a.firstJoinedAt!,
        })),
        maxParticipants: MAX_LIVE_PARTICIPANTS,
      }
    }
  }

  // Every endpoint is handled above; this only runs if one is added without a mock.
  return fail(501, 'NOT_MOCKED', `No mock for ${method} ${path} yet`)
}
