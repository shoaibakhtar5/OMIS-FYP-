import { ENDPOINTS, type EndpointName } from '../api/endpoints'
import { ApiRequestError } from '../api/errors'
import {
  canTransition,
  isRole,
  REVIEWER_ROLES,
  type ApproveTaskRequest,
  type AssignTaskRequest,
  type CreateUserRequest,
  type Meeting,
  type OrgSettings,
  type Paginated,
  type RegisterRequest,
  type ScheduleMeetingRequest,
  type SpeakerMappingRequest,
  type Task,
  type TaskStatus,
  type UpdateMeetingRequest,
  type UpdateUserRequest,
  type User,
} from '../types'
import { buildDashboard, DASHBOARD_KIND_BY_ROLE, MOCK_NOW } from './dashboards'
import {
  MOCK_ANALYSES,
  MOCK_AUDIT_LOG,
  MOCK_MEETINGS,
  MOCK_PARTICIPANTS,
  MOCK_RECORDINGS,
  MOCK_SETTINGS,
  MOCK_SPEAKER_MAPPINGS,
  MOCK_TASKS,
  MOCK_TRANSCRIPTS,
} from './data'
import { MOCK_EXTRA_USERS, MOCK_USERS } from './users'

/*
  Fake backend used when VITE_USE_MOCKS is not "false".
  It copies the rules the real server must enforce, so screens behave
  realistically: tokens, organization filtering, role checks, meeting states
  and task transitions. Data lives in memory and resets on page reload.
*/

/** Artificial delay so loading states are visible. Tests set it to 0. */
export const mockSettings = { delayMs: 300 }

function freshDb() {
  return structuredClone({
    users: [...Object.values(MOCK_USERS), ...MOCK_EXTRA_USERS],
    auditLog: MOCK_AUDIT_LOG,
    meetings: MOCK_MEETINGS,
    tasks: MOCK_TASKS,
    participants: MOCK_PARTICIPANTS,
    recordings: MOCK_RECORDINGS,
    mappings: MOCK_SPEAKER_MAPPINGS,
    settings: MOCK_SETTINGS,
  })
}

let db = freshDb()
let nextId = 100

/** Restores the mock data (used by tests). */
export function resetMockData() {
  db = freshDb()
}

function fail(status: number, code: string, message: string): never {
  throw new ApiRequestError(status, code, message)
}

function newId(prefix: string) {
  nextId += 1
  return `${prefix}-${nextId}`
}

function tokensFor(user: User) {
  return {
    accessToken: `mock-access-${user.id}`,
    refreshToken: `mock-refresh-${user.id}`,
    expiresIn: 1800,
  }
}

function userFromToken(token: string | null): User {
  const id = token?.startsWith('mock-access-') ? token.slice('mock-access-'.length) : null
  const user = db.users.find((candidate) => candidate.id === id && candidate.active)
  if (!user) fail(401, 'UNAUTHORIZED', 'Not signed in')
  return user
}

/** Same check as the server: the role must be in the endpoint's access list. */
function requireAccess(user: User, name: EndpointName) {
  const { access } = ENDPOINTS[name]
  if (access !== 'PUBLIC' && !access.includes(user.role)) {
    fail(403, 'FORBIDDEN', 'Your role cannot do this')
  }
}

function paginate<T>(items: T[], query: URLSearchParams): Paginated<T> {
  const page = Number(query.get('page') ?? 1)
  const pageSize = Number(query.get('pageSize') ?? 20)
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}

/** Meetings the user may see: CEO sees all in the org, others only their own. */
function visibleMeetings(user: User): Meeting[] {
  return db.meetings.filter(
    (m) =>
      m.orgId === user.orgId &&
      (user.role === 'CEO' || m.organizerId === user.id || m.participantIds.includes(user.id)),
  )
}

function findMeeting(user: User, id: string): Meeting {
  const meeting = visibleMeetings(user).find((m) => m.id === id)
  if (!meeting) fail(404, 'NOT_FOUND', 'Meeting not found')
  return meeting
}

function requireOrganizer(user: User, meeting: Meeting) {
  if (meeting.organizerId !== user.id) {
    fail(403, 'FORBIDDEN', 'Only the organizer can do this')
  }
}

function requireStatus(meeting: Meeting, ...allowed: Meeting['status'][]) {
  if (!allowed.includes(meeting.status)) {
    fail(400, 'INVALID_STATE', `Not allowed while the meeting is ${meeting.status}`)
  }
}

function findTask(user: User, id: string): Task {
  const task = db.tasks.find((t) => t.id === id && t.orgId === user.orgId)
  if (!task) fail(404, 'NOT_FOUND', 'Task not found')
  return task
}

/** Records an admin action, newest first, like the server's audit log. */
function audit(actor: User, action: string, target: string) {
  db.auditLog.unshift({ id: newId('a'), actorId: actor.id, action, target, at: MOCK_NOW })
}

function findOrgUser(user: User, id: string): User {
  const found = db.users.find((u) => u.id === id && u.orgId === user.orgId)
  if (!found) fail(404, 'NOT_FOUND', 'User not found')
  return found
}

/** Finds which contract endpoint a request is for, and its path parameters. */
function matchEndpoint(method: string, path: string) {
  for (const [name, endpoint] of Object.entries(ENDPOINTS)) {
    if (endpoint.method !== method) continue
    const pattern = new RegExp('^' + endpoint.path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)') + '$')
    const match = pattern.exec(path)
    if (match) return { name: name as EndpointName, params: match.groups ?? {} }
  }
  return null
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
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
    case 'login': {
      // Any password works for the mock users (e.g. ceo@omis.test).
      const { email, password } = (body ?? {}) as { email?: string; password?: string }
      const user = db.users.find((candidate) => candidate.email === email)
      // Same message for every failure so the form does not reveal which accounts exist.
      if (!user || !password || !user.active || user.invitationPending) {
        fail(401, 'INVALID_CREDENTIALS', 'Wrong e-mail address or password')
      }
      return tokensFor(user)
    }

    case 'register': {
      const input = body as RegisterRequest
      if (db.users.some((u) => u.email === input.email)) {
        fail(409, 'EMAIL_TAKEN', 'This email is already registered')
      }
      const user: User = {
        id: newId('u'),
        orgId: newId('org'),
        name: input.name,
        email: input.email,
        role: 'SUPER_ADMIN',
        department: null,
        active: true,
        invitationPending: false,
        createdAt: MOCK_NOW,
      }
      db.users.push(user)
      return tokensFor(user)
    }

    case 'refresh': {
      const { refreshToken } = (body ?? {}) as { refreshToken?: string }
      const userId = refreshToken?.replace('mock-refresh-', '')
      const user = db.users.find((u) => u.id === userId && u.active)
      if (!user) fail(401, 'UNAUTHORIZED', 'Refresh token is not valid')
      return tokensFor(user)
    }
  }

  // ---- Everything else needs a signed-in user with the right role
  const user = userFromToken(token)
  requireAccess(user, name)

  switch (name) {
    case 'logout':
      return undefined

    case 'me':
      return user

    // ---- Users
    case 'listUsers':
      return paginate(
        db.users.filter((u) => u.orgId === user.orgId),
        query,
      )

    case 'createUser': {
      const input = body as CreateUserRequest
      if (!isRole(input.role)) fail(400, 'VALIDATION', 'Unknown role')
      if (db.users.some((u) => u.email === input.email)) {
        fail(409, 'EMAIL_TAKEN', 'This email is already registered')
      }
      const created: User = {
        id: newId('u'),
        orgId: user.orgId,
        name: input.name,
        email: input.email,
        role: input.role,
        department: input.department ?? null,
        active: true,
        invitationPending: true,
        createdAt: MOCK_NOW,
      }
      db.users.push(created)
      audit(user, 'user_invited', created.name)
      return created
    }

    case 'updateUser': {
      const target = findOrgUser(user, id)
      const changes = body as UpdateUserRequest
      if (changes.role && changes.role !== target.role) audit(user, 'role_changed', target.name)
      return Object.assign(target, changes)
    }

    case 'deactivateUser': {
      const target = findOrgUser(user, id)
      if (target.id === user.id) fail(400, 'SELF_DEACTIVATION', 'You cannot deactivate yourself')
      target.active = false
      audit(user, 'user_deactivated', target.name)
      return target
    }

    case 'reactivateUser': {
      const target = findOrgUser(user, id)
      target.active = true
      audit(user, 'user_reactivated', target.name)
      return target
    }

    // ---- Meetings
    case 'listMeetings':
      return paginate(visibleMeetings(user), query)

    case 'scheduleMeeting': {
      const input = body as ScheduleMeetingRequest
      if (!input.title?.trim()) fail(400, 'VALIDATION', 'Enter a title')
      if (new Date(input.scheduledEnd) <= new Date(input.scheduledStart)) {
        fail(400, 'VALIDATION', 'The meeting must end after it starts')
      }
      if (input.source === 'LIVE' && new Date(input.scheduledStart).getTime() < Date.now()) {
        fail(400, 'PAST_DATE', 'A live meeting cannot be scheduled in the past')
      }
      for (const participantId of input.participantIds) findOrgUser(user, participantId)
      const meetingId = newId('m')
      const created: Meeting = {
        ...input,
        id: meetingId,
        orgId: user.orgId,
        organizerId: user.id,
        status: 'SCHEDULED',
        joinLink: input.source === 'LIVE' ? `/meetings/${meetingId}/join` : null,
        participantIds: [...new Set([user.id, ...input.participantIds])],
        createdAt: MOCK_NOW,
      }
      db.meetings.push(created)
      return created
    }

    case 'getMeeting':
      return findMeeting(user, id)

    case 'updateMeeting': {
      const meeting = findMeeting(user, id)
      requireOrganizer(user, meeting)
      requireStatus(meeting, 'SCHEDULED')
      return Object.assign(meeting, body as UpdateMeetingRequest)
    }

    case 'cancelMeeting': {
      const meeting = findMeeting(user, id)
      requireOrganizer(user, meeting)
      if (meeting.status === 'LIVE') {
        fail(400, 'INVALID_STATE', 'This meeting is live. End it instead of cancelling it.')
      }
      if (meeting.status === 'CANCELLED') fail(400, 'INVALID_STATE', 'Already cancelled.')
      if (meeting.status !== 'SCHEDULED') {
        fail(400, 'INVALID_STATE', 'This meeting has already taken place and cannot be cancelled.')
      }
      meeting.status = 'CANCELLED'
      return meeting
    }

    case 'startMeeting': {
      const meeting = findMeeting(user, id)
      requireOrganizer(user, meeting)
      if (meeting.source !== 'LIVE') fail(400, 'INVALID_STATE', 'Uploads cannot be started')
      requireStatus(meeting, 'SCHEDULED')
      meeting.status = 'LIVE'
      return meeting
    }

    case 'endMeeting': {
      const meeting = findMeeting(user, id)
      requireOrganizer(user, meeting)
      requireStatus(meeting, 'LIVE')
      // The real server now starts processing (TRANSCRIBING, then ANALYZING).
      meeting.status = 'RECORDED'
      return meeting
    }

    case 'joinMeeting': {
      const meeting = findMeeting(user, id)
      if (!meeting.participantIds.includes(user.id)) {
        fail(403, 'NOT_INVITED', 'Only invited users can join this meeting')
      }
      requireStatus(meeting, 'LIVE')
      return {
        token: `mock-join-${meeting.id}-${user.id}`,
        serverUrl: 'wss://live.omis.test',
        expiresAt: '2026-11-29T12:10:00+05:00',
      }
    }

    case 'uploadRecording': {
      const meeting = findMeeting(user, id)
      const { consentConfirmed } = (body ?? {}) as { consentConfirmed?: boolean | string }
      if (meeting.source !== 'UPLOAD') fail(400, 'INVALID_STATE', 'This is a live meeting')
      if (consentConfirmed !== true && consentConfirmed !== 'true') {
        fail(400, 'CONSENT_REQUIRED', 'Confirm that everyone agreed to be recorded')
      }
      requireStatus(meeting, 'SCHEDULED', 'FAILED')
      meeting.status = 'UPLOADED'
      const recording = {
        id: newId('r'),
        meetingId: meeting.id,
        source: 'UPLOAD' as const,
        files: [`uploads/${meeting.id}/recording`],
        durationSec: 0,
        consentConfirmed: true,
      }
      db.recordings.push(recording)
      return recording
    }

    case 'getMeetingStatus': {
      const meeting = findMeeting(user, id)
      return {
        meetingId: meeting.id,
        status: meeting.status,
        error: meeting.status === 'FAILED' ? 'Processing failed' : null,
        updatedAt: MOCK_NOW,
      }
    }

    // ---- Transcript and analysis
    case 'getTranscript': {
      const meeting = findMeeting(user, id)
      const segments = MOCK_TRANSCRIPTS[meeting.id]
      if (!segments) fail(404, 'NOT_READY', 'The transcript is not ready yet')
      // Fill in mapped speakers for uploads.
      const mappings = db.mappings[meeting.id] ?? []
      return {
        meetingId: meeting.id,
        segments: segments.map((s) => {
          const mapped = mappings.find((m) => m.label === s.speakerLabel)?.userId
          return mapped ? { ...s, speakerUserId: mapped } : s
        }),
      }
    }

    case 'getSpeakerMapping': {
      const meeting = findMeeting(user, id)
      if (meeting.source !== 'UPLOAD') fail(400, 'LIVE_MEETING', 'Live meetings need no mapping')
      return db.mappings[meeting.id] ?? []
    }

    case 'saveSpeakerMapping': {
      const meeting = findMeeting(user, id)
      if (meeting.source !== 'UPLOAD') fail(400, 'LIVE_MEETING', 'Live meetings need no mapping')
      requireStatus(meeting, 'AWAITING_SPEAKER_MAPPING')
      const { mappings } = body as SpeakerMappingRequest
      for (const mapping of mappings) {
        if (mapping.userId) findOrgUser(user, mapping.userId)
      }
      db.mappings[meeting.id] = mappings
      meeting.status = 'ANALYZING'
      return mappings
    }

    case 'getAnalysis': {
      const analysis = MOCK_ANALYSES[findMeeting(user, id).id]
      if (!analysis) fail(404, 'NOT_READY', 'The analysis is not ready yet')
      return analysis
    }

    // ---- Tasks
    case 'listTasks': {
      const status = query.get('status')
      const mine = query.get('mine') === 'true'
      const visible = db.tasks.filter(
        (task) =>
          task.orgId === user.orgId &&
          (!status || task.status === status) &&
          (!mine || task.ownerId === user.id),
      )
      return paginate(visible, query)
    }

    case 'listMeetingTasks': {
      const meeting = findMeeting(user, id)
      return db.tasks.filter((t) => t.meetingId === meeting.id)
    }

    case 'approveTask':
    case 'rejectTask': {
      const task = findTask(user, id)
      if (task.status !== 'SUGGESTED') {
        fail(400, 'INVALID_TRANSITION', 'Only suggested tasks can be reviewed')
      }
      if (name === 'approveTask') {
        const changes = (body ?? {}) as ApproveTaskRequest
        if (changes.ownerId) findOrgUser(user, changes.ownerId)
        if (changes.ownerId !== undefined) task.ownerId = changes.ownerId
        if (changes.dueDate !== undefined) task.dueDate = changes.dueDate
      }
      task.status = name === 'approveTask' ? 'APPROVED' : 'REJECTED'
      task.reviewedBy = user.id
      return task
    }

    case 'updateTaskStatus': {
      const task = findTask(user, id)
      const next = (body as { status?: TaskStatus } | undefined)?.status
      // Suggested tasks go through approve/reject, never through this endpoint.
      if (task.status === 'SUGGESTED' || !next || !canTransition(task.status, next)) {
        fail(400, 'INVALID_TRANSITION', `Cannot move a task from ${task.status} to ${next}`)
      }
      // Later status changes: the task owner or a reviewer.
      if (task.ownerId !== user.id && !REVIEWER_ROLES.includes(user.role)) {
        fail(403, 'FORBIDDEN', 'You cannot change this task')
      }
      task.status = next
      return task
    }

    case 'assignTask': {
      const task = findTask(user, id)
      if (task.status !== 'APPROVED' && task.status !== 'IN_PROGRESS') {
        fail(400, 'INVALID_STATE', 'Only approved or in-progress tasks can be reassigned')
      }
      const { ownerId, dueDate } = body as AssignTaskRequest
      task.ownerId = findOrgUser(user, ownerId).id
      if (dueDate !== undefined) task.dueDate = dueDate
      return task
    }

    // ---- Dashboards, search, admin
    case 'getDashboard': {
      const kind = DASHBOARD_KIND_BY_ROLE[user.role]
      if (!kind || params.role !== kind) fail(403, 'FORBIDDEN', 'This is not your dashboard')
      const orgMeetings = db.meetings.filter((m) => m.orgId === user.orgId)
      return buildDashboard(kind, {
        user,
        users: db.users.filter((u) => u.orgId === user.orgId),
        meetings: user.role === 'CEO' || kind === 'hr' ? orgMeetings : visibleMeetings(user),
        tasks: db.tasks.filter((t) => t.orgId === user.orgId),
        participants: db.participants,
      })
    }

    case 'search': {
      const q = (query.get('q') ?? '').toLowerCase()
      if (!q) fail(400, 'VALIDATION', 'Search text is required')
      const meetings = visibleMeetings(user)
      const meetingIds = new Set(meetings.map((m) => m.id))
      return [
        ...meetings
          .filter((m) => `${m.title} ${m.agenda}`.toLowerCase().includes(q))
          .map((m) => ({
            type: 'MEETING' as const,
            id: m.id,
            meetingId: m.id,
            title: m.title,
            snippet: m.agenda,
          })),
        ...db.tasks
          .filter((t) => meetingIds.has(t.meetingId) && t.title.toLowerCase().includes(q))
          .map((t) => ({
            type: 'TASK' as const,
            id: t.id,
            meetingId: t.meetingId,
            title: t.title,
            snippet: t.description,
          })),
      ]
    }

    case 'getAuditLog': {
      const actorId = query.get('actorId')
      const action = query.get('action')
      const since = query.get('since')
      // Unknown actors (failed logins) belong to the demo organization here.
      const orgUserIds = new Set(db.users.filter((u) => u.orgId === user.orgId).map((u) => u.id))
      return paginate(
        db.auditLog.filter(
          (entry) =>
            (entry.actorId === null || orgUserIds.has(entry.actorId)) &&
            (!actorId || entry.actorId === actorId) &&
            (!action || entry.action === action) &&
            (!since || new Date(entry.at) >= new Date(since)),
        ),
        query,
      )
    }

    case 'getSettings':
      return db.settings

    case 'updateSettings': {
      const input = body as OrgSettings
      if (!Number.isInteger(input.retentionDays) || input.retentionDays < 0) {
        fail(400, 'VALIDATION', 'Retention must be 0 or more whole days')
      }
      if (!input.organizationName.trim()) fail(400, 'VALIDATION', 'Organization name is required')
      if (input.retentionDays !== db.settings.retentionDays) {
        audit(user, 'settings_changed', 'Retention')
      }
      db.settings = input
      return input
    }
  }

  // Every endpoint is handled above; this only runs if one is added without a mock.
  return fail(501, 'NOT_MOCKED', `No mock for ${method} ${path} yet`)
}
