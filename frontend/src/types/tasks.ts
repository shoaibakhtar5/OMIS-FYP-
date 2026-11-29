import type { DateOnly, Id, ISODate, PageQuery, UserRef } from './common'

export type TaskStatus = 'SUGGESTED' | 'APPROVED' | 'REJECTED' | 'IN_PROGRESS' | 'COMPLETED'

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  SUGGESTED: 'Suggested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
}

/** Created by the analysis, or added by a reviewer (UC-18). */
export type TaskOrigin = 'SYSTEM' | 'MANUAL'

/** Longest allowed task title (FR-TM-17). */
export const TASK_TITLE_MAX = 200

export interface Task {
  id: Id
  orgId: Id
  meetingId: Id
  meetingTitle: string
  title: string
  description: string
  /** Confirmed owner. Required before approval (BR-11). */
  ownerId: Id | null
  ownerName: string | null
  /** Proposal by the owner resolver; never assigns work by itself (CON-08). */
  suggestedOwnerId: Id | null
  /** Why that owner was suggested, quoting the passage (FR-TM-04). */
  ownerReason: string | null
  /** Possible owners when a name matched more than one user (FR-TM-03). */
  ownerCandidates: UserRef[]
  /** No owner could be determined: the reviewer must pick one. */
  ownerNeeded: boolean
  dueDate: DateOnly | null
  status: TaskStatus
  origin: TaskOrigin
  rejectReason: string | null
  /** Transcript passages the task was taken from (FR-TM-16). */
  sourceSegmentIds: Id[]
  createdAt: ISODate
  updatedAt: ISODate
}

/*
  Allowed status changes (SRS Table 16, BR-09):
  Suggested   -> Approved / Rejected   (reviewer)
  Approved    -> In Progress / Completed (assignee)
  In Progress -> Completed             (assignee)
  Completed   -> In Progress           (assignee reopens)
  Rejected is final in release 1.0.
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

/** EP-33 GET /tasks/mine. */
export interface MyTasksQuery extends PageQuery {
  status?: TaskStatus
}

/** EP-29: a reviewer edits a suggested task before approving it. */
export interface EditTaskRequest {
  title?: string
  description?: string
  ownerId?: Id | null
  dueDate?: DateOnly | null
}

/** EP-30: approve, optionally with last edits. An owner must be set. */
export type ApproveTaskRequest = EditTaskRequest

export interface ApproveBatchRequest {
  taskIds: Id[]
}

/** Tasks without an owner are skipped and listed (FR-TM-09). */
export interface ApproveBatchResponse {
  approved: Task[]
  skipped: { taskId: Id; reason: string }[]
}

export interface RejectTaskRequest {
  reason?: string
}

/** EP-31: change the owner of an approved or in-progress task. */
export interface ReassignTaskRequest {
  ownerId: Id
}

/** EP-32: add a task the analysis missed; created as Approved (UC-18). */
export interface CreateTaskRequest {
  title: string
  description?: string
  ownerId: Id
  dueDate?: DateOnly | null
}

/** EP-33 POST: the assignee starts, completes or reopens a task (UC-19). */
export interface UpdateTaskStatusRequest {
  status: TaskStatus
}

export type TaskHistoryAction =
  'CREATED' | 'EDITED' | 'APPROVED' | 'REJECTED' | 'REASSIGNED' | 'STATUS_CHANGED'

/** Append-only history of a task (FR-TM-10, DBR-07). */
export interface TaskHistoryEntry {
  id: Id
  taskId: Id
  /** Null for the system. */
  userId: Id | null
  userName: string | null
  action: TaskHistoryAction
  oldValues: Record<string, unknown>
  newValues: Record<string, unknown>
  at: ISODate
}
