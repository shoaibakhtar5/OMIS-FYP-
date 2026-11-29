import type { Id, ISODate, PageQuery } from './common'

export type TaskStatus = 'SUGGESTED' | 'APPROVED' | 'REJECTED' | 'IN_PROGRESS' | 'COMPLETED'

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  SUGGESTED: 'Suggested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
}

export interface Task {
  id: Id
  meetingId: Id
  orgId: Id
  title: string
  description: string
  /** Resolved owner. Null until a real user is matched (the LLM never sets this). */
  ownerId: Id | null
  /** Name the LLM extracted from the transcript, before matching to a user. */
  ownerSuggestedName: string
  dueDate: ISODate | null
  status: TaskStatus
  /** Transcript segments the task was taken from (evidence). */
  sourceSegmentIds: Id[]
  /** Reviewer who approved or rejected the task. */
  reviewedBy: Id | null
  createdAt: ISODate
}

/*
  Allowed status changes (human-in-the-loop workflow):
  Suggested   -> Approved / Rejected   (reviewer only)
  Approved    -> In Progress / Completed
  In Progress -> Completed
  Completed   -> In Progress (reopen)
  Rejected is final.
*/
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  SUGGESTED: ['APPROVED', 'REJECTED'],
  APPROVED: ['IN_PROGRESS', 'COMPLETED'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: ['IN_PROGRESS'],
  REJECTED: [],
}

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to)
}

/** Query of GET /tasks. `mine=true` returns only tasks owned by the caller. */
export interface TaskQuery extends PageQuery {
  mine?: boolean
  status?: TaskStatus
}

/** The reviewer may fix the owner and due date while approving. */
export interface ApproveTaskRequest {
  ownerId?: Id | null
  dueDate?: ISODate | null
}

export interface RejectTaskRequest {
  reason?: string
}

/** Used for every change after approval (see TASK_TRANSITIONS). */
export interface UpdateTaskStatusRequest {
  status: TaskStatus
}

/** Reviewer reassigns an approved or in-progress task. */
export interface AssignTaskRequest {
  ownerId: Id
  dueDate?: ISODate | null
}
