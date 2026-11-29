import type { ApproveTaskRequest, TaskQuery, TaskStatus } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** Tasks in the signed-in user's organization. `mine: true` for "My tasks". */
export function listTasks(query: TaskQuery = {}) {
  return callEndpoint(ENDPOINTS.listTasks, { input: query })
}

/** Reviewer approves a suggested task, optionally fixing owner and due date. */
export function approveTask(id: string, changes: ApproveTaskRequest = {}) {
  return callEndpoint(ENDPOINTS.approveTask, { params: { id }, input: changes })
}

export function rejectTask(id: string, reason?: string) {
  return callEndpoint(ENDPOINTS.rejectTask, { params: { id }, input: { reason } })
}

/** Moves an approved task on. The server rejects transitions that are not allowed. */
export function updateTaskStatus(id: string, status: TaskStatus) {
  return callEndpoint(ENDPOINTS.updateTaskStatus, { params: { id }, input: { status } })
}
