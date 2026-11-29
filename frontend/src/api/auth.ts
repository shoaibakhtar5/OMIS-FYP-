import type { RegisterRequest, User } from '../types'
import { apiClient, callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'
import { endSession, getAccessToken, getRefreshToken } from './tokens'

/** Signs in, stores the tokens, then loads the signed-in user. */
export async function login(email: string, password: string, remember = false): Promise<User> {
  const tokens = await callEndpoint(ENDPOINTS.login, { input: { email, password } })
  apiClient.startSession(tokens, remember)
  return getMe()
}

/** Creates the organization and its first user, then signs in as that user. */
export async function register(input: RegisterRequest, remember = false): Promise<User> {
  const tokens = await callEndpoint(ENDPOINTS.register, { input })
  apiClient.startSession(tokens, remember)
  return getMe()
}

export function getMe() {
  return callEndpoint(ENDPOINTS.me)
}

/**
 * After a page reload only the refresh token is left (the access token lived
 * in memory). Swap it for new tokens and load the user, or return null.
 */
export async function restoreSession(): Promise<User | null> {
  if (!getRefreshToken()) return null
  if (!(await apiClient.refresh())) {
    endSession('expired')
    return null
  }
  return getMe().catch(() => null)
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
