import type { ApproveTaskRequest, EditTaskRequest, MyTasksQuery, TaskStatus } from '../types'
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

/** EP-29: a reviewer changes a suggested task before deciding. */
export function editTask(id: string, changes: EditTaskRequest) {
  return callEndpoint(ENDPOINTS.editTask, { params: { id }, input: changes })
}

/** EP-30: approve several tasks; those without an owner are skipped and listed. */
export function approveTasks(taskIds: string[]) {
  return callEndpoint(ENDPOINTS.approveTasksBatch, { input: { taskIds } })
}

/** EP-34: who changed the task and when. */
export function taskHistory(id: string) {
  return callEndpoint(ENDPOINTS.taskHistory, { params: { id } })
}
