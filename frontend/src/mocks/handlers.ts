import { ENDPOINTS, type EndpointName } from '../api/endpoints'
import { ApiRequestError } from '../api/errors'
import {
  canTransition,
  MEETING_ROLES,
  REVIEWER_ROLES,
  type ApproveTaskRequest,
  type Paginated,
  type Task,
  type TaskStatus,
  type User,
} from '../types'
import { MOCK_MEETINGS, MOCK_TASKS } from './data'
import { MOCK_USERS } from './users'

/*
  Fake backend used when VITE_USE_MOCKS is not "false".
  It copies the rules the real server must enforce, so screens behave
  realistically: tokens, organization filtering, role checks and task
  transitions. Data lives in memory and resets on page reload.
*/

/** Artificial delay so loading states are visible. Tests set it to 0. */
export const mockSettings = { delayMs: 300 }

const tasks: Task[] = structuredClone(MOCK_TASKS)

/** Restores the mock data (used by tests). */
export function resetMockData() {
  tasks.splice(0, tasks.length, ...structuredClone(MOCK_TASKS))
}

function fail(status: number, code: string, message: string): never {
  throw new ApiRequestError(status, code, message)
}

function userFromToken(token: string | null): User {
  const id = token?.startsWith('mock-access-') ? token.slice('mock-access-'.length) : null
  const user = Object.values(MOCK_USERS).find((candidate) => candidate.id === id)
  if (!user) fail(401, 'UNAUTHORIZED', 'Not signed in')
  return user
}

/** Super Admin and HR never receive meeting content. */
function requireMeetingAccess(user: User) {
  if (!MEETING_ROLES.includes(user.role)) {
    fail(403, 'FORBIDDEN', 'Your role cannot read meeting content')
  }
}

function requireReviewer(user: User) {
  if (!REVIEWER_ROLES.includes(user.role)) fail(403, 'FORBIDDEN', 'Only reviewers can do this')
}

function paginate<T>(items: T[], query: URLSearchParams): Paginated<T> {
  const page = Number(query.get('page') ?? 1)
  const pageSize = Number(query.get('pageSize') ?? 20)
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}

function findTask(user: User, id: string): Task {
  const task = tasks.find((t) => t.id === id && t.orgId === user.orgId)
  if (!task) fail(404, 'NOT_FOUND', 'Task not found')
  return task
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

  // Any password works for the mock users (e.g. ceo@omis.test).
  if (name === 'login') {
    const { email, password } = (body ?? {}) as { email?: string; password?: string }
    const user = Object.values(MOCK_USERS).find((candidate) => candidate.email === email)
    if (!user || !password) fail(401, 'INVALID_CREDENTIALS', 'Wrong email or password')
    return {
      accessToken: `mock-access-${user.id}`,
      refreshToken: `mock-refresh-${user.id}`,
      expiresIn: 1800,
    }
  }

  const user = userFromToken(token)

  switch (name) {
    case 'me':
      return user

    case 'listMeetings':
      requireMeetingAccess(user)
      return paginate(
        MOCK_MEETINGS.filter((m) => m.orgId === user.orgId),
        query,
      )

    case 'getMeeting': {
      requireMeetingAccess(user)
      const meeting = MOCK_MEETINGS.find((m) => m.id === id && m.orgId === user.orgId)
      if (!meeting) fail(404, 'NOT_FOUND', 'Meeting not found')
      return meeting
    }

    case 'listTasks': {
      requireMeetingAccess(user)
      const status = query.get('status')
      const mine = query.get('mine') === 'true'
      const visible = tasks.filter(
        (task) =>
          task.orgId === user.orgId &&
          (!status || task.status === status) &&
          (!mine || task.ownerId === user.id),
      )
      return paginate(visible, query)
    }

    case 'approveTask':
    case 'rejectTask': {
      requireReviewer(user)
      const task = findTask(user, id)
      if (task.status !== 'SUGGESTED') {
        fail(400, 'INVALID_TRANSITION', 'Only suggested tasks can be reviewed')
      }
      if (name === 'approveTask') {
        const changes = (body ?? {}) as ApproveTaskRequest
        if (changes.ownerId !== undefined) task.ownerId = changes.ownerId
        if (changes.dueDate !== undefined) task.dueDate = changes.dueDate
      }
      task.status = name === 'approveTask' ? 'APPROVED' : 'REJECTED'
      task.reviewedBy = user.id
      return task
    }

    case 'updateTaskStatus': {
      requireMeetingAccess(user)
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

    default:
      return fail(501, 'NOT_MOCKED', `No mock for ${method} ${path} yet`)
  }
}
