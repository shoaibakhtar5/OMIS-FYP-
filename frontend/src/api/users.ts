import type { CreateUserRequest, UpdateUserRequest } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** Every user of the organization. 200 is plenty for one organization. */
export async function listAllUsers() {
  const page = await callEndpoint(ENDPOINTS.listUsers, { input: { pageSize: 200 } })
  return page.items
}

export function inviteUser(input: CreateUserRequest) {
  return callEndpoint(ENDPOINTS.createUser, { input })
}

export function updateUser(id: string, changes: UpdateUserRequest) {
  return callEndpoint(ENDPOINTS.updateUser, { params: { id }, input: changes })
}

export function deactivateUser(id: string) {
  return callEndpoint(ENDPOINTS.deactivateUser, { params: { id } })
}

export function reactivateUser(id: string) {
  return callEndpoint(ENDPOINTS.reactivateUser, { params: { id } })
}
