import type { CreateUserRequest, UpdateUserRequest } from '../types'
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

/** Active users for participant and owner pickers (managers). */
export function userDirectory() {
  return callEndpoint(ENDPOINTS.userDirectory)
}
