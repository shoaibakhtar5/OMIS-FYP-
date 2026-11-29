import type { ApproveTaskRequest, MyTasksQuery, TaskStatus } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** The caller's approved, in-progress and completed tasks (SC-10). */
export function myTasks(query: MyTasksQuery = {}) {
  return callEndpoint(ENDPOINTS.myTasks, { input: query })
}

/** Suggested tasks of the meetings the caller may review (SC-09). */
export function reviewQueue() {
  return callEndpoint(ENDPOINTS.reviewQueue)
}

/** Approve a suggested task, optionally with last edits; an owner is required. */
export function approveTask(id: string, changes: ApproveTaskRequest = {}) {
  return callEndpoint(ENDPOINTS.approveTask, { params: { id }, input: changes })
}

export function rejectTask(id: string, reason?: string) {
  return callEndpoint(ENDPOINTS.rejectTask, { params: { id }, input: { reason } })
}

/** The assignee starts, completes or reopens a task (UC-19). */
export function updateTaskStatus(id: string, status: TaskStatus) {
  return callEndpoint(ENDPOINTS.updateTaskStatus, { params: { id }, input: { status } })
}
