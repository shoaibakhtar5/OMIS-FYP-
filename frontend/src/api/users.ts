import type { CreateUserRequest, UpdateProfileRequest, UpdateUserRequest } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** Every user of the organization (Super Admin). 200 is plenty for one organization. */
export async function listAllUsers() {
  const page = await callEndpoint(ENDPOINTS.listUsers, { input: { pageSize: 200 } })
  return page.items
}

/** Creates an Invited account and a one-time password link (UC-04). */
export function inviteUser(input: CreateUserRequest) {
  return callEndpoint(ENDPOINTS.createUser, { input })
}

/** Change role, status (deactivate / reactivate), name or department (UC-05). */
export function updateUser(id: string, changes: UpdateUserRequest) {
  return callEndpoint(ENDPOINTS.updateUser, { params: { id }, input: changes })
}

export function issuePasswordLink(id: string) {
  return callEndpoint(ENDPOINTS.issuePasswordLink, { params: { id } })
}

/**
 * EP-10: active users for the participant and task-owner pickers. The
 * Super Admin is left out: they cannot take part in meetings or own tasks
 * (BR-07), and the B-02 server refuses them as participants
 * (INVALID_PARTICIPANT). The B-01 server still lists them.
 */
export async function userDirectory() {
  const entries = await callEndpoint(ENDPOINTS.userDirectory)
  return entries.filter((entry) => entry.role !== 'SUPER_ADMIN')
}

/**
 * The signed-in user changes their own name, department or password (EP-11).
 * A new password needs the current one.
 */
export function updateProfile(changes: UpdateProfileRequest) {
  return callEndpoint(ENDPOINTS.updateProfile, { input: changes })
}
