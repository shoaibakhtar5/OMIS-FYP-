import type { User } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'
import { clearTokens, setTokens } from './tokens'

/** Signs in, stores the tokens, then loads the signed-in user. */
export async function login(email: string, password: string): Promise<User> {
  const tokens = await callEndpoint(ENDPOINTS.login, { input: { email, password } })
  setTokens(tokens)
  return getMe()
}

export function getMe() {
  return callEndpoint(ENDPOINTS.me)
}

export function logout() {
  // TODO(A-02): also call ENDPOINTS.logout so the server revokes the refresh token.
  clearTokens()
}
