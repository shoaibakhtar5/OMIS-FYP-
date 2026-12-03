import type { OrganizationAccessRequest, User } from '../types'
import { apiClient, callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'
import { endSession, getAccessToken, getRefreshToken } from './tokens'

/** Signs in, stores the tokens, then loads the signed-in user (UC-02). */
export async function login(email: string, password: string): Promise<User> {
  const tokens = await callEndpoint(ENDPOINTS.login, { input: { email, password } })
  apiClient.startSession(tokens)
  return getProfile()
}

/**
 * EP-01: an organization asks to join OMIS. Nobody is signed in: the
 * platform Super Admin approves the request and the contact person then
 * receives a one-time link for the organization's CEO account.
 */
export function requestOrganizationAccess(input: OrganizationAccessRequest) {
  return callEndpoint(ENDPOINTS.requestOrganizationAccess, { input })
}

export function getProfile() {
  return callEndpoint(ENDPOINTS.getProfile)
}

/** UC-03 step 1: the answer is the same whether or not the address is registered. */
export function requestPasswordReset(email: string) {
  return callEndpoint(ENDPOINTS.requestPasswordReset, { input: { email } })
}

/** UC-03 step 3 and invitation links: set a new password with a one-time token. */
export function confirmPasswordReset(token: string, password: string) {
  return callEndpoint(ENDPOINTS.confirmPasswordReset, { input: { token, password } })
}

/**
 * After a page reload only the refresh token is left (the access token lived
 * in memory). Swap it for new tokens and load the user, or return null.
 */
export async function restoreSession(): Promise<User | null> {
  if (!getRefreshToken()) return null
  if (!(await apiClient.refresh())) {
    // A suspended organization has already ended the session with its reason.
    if (getRefreshToken()) endSession('expired')
    return null
  }
  return getProfile().catch(() => null)
}

/** Tells the server to revoke the refresh token, then clears everything locally. */
export async function logout() {
  const refreshToken = getRefreshToken()
  if (refreshToken && getAccessToken()) {
    // Signing out locally must work even if the server call fails.
    await callEndpoint(ENDPOINTS.logout, { input: { refreshToken } }).catch(() => undefined)
  }
  endSession('logout')
}
