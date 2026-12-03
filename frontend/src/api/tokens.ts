import type { TokenPair } from '../types'

/*
  Token storage (NFR-SEC-03).
  - Access token (30 minutes): memory only, so no script can read it from
    storage and it is gone when the tab closes.
  - Refresh token (7 days): sessionStorage, so a page reload keeps the user
    signed in, and closing the tab signs them out. Nothing is kept after that.
  Once the backend can set the refresh token as an httpOnly cookie, only the
  access token stays here.
*/

const REFRESH_KEY = 'omis-refresh-token'

let accessToken: string | null = null
let accessExpiresAt = 0

/**
 * Why a session ended:
 * - logout: the user signed out
 * - expired: the refresh failed or the user was inactive for 30 minutes
 * - suspended: the Super Admin suspended the user's organization
 */
export type SessionEndReason = 'logout' | 'expired' | 'suspended'
type SessionEndListener = (reason: SessionEndReason) => void
const listeners = new Set<SessionEndListener>()

function writeRefreshToken(value: string | null) {
  try {
    if (value) sessionStorage.setItem(REFRESH_KEY, value)
    else sessionStorage.removeItem(REFRESH_KEY)
  } catch {
    // Storage blocked (private mode): the session then lasts until a reload.
  }
}

export function getAccessToken() {
  return accessToken
}

/** Milliseconds since 1970 when the access token expires (0 when signed out). */
export function getAccessTokenExpiry() {
  return accessExpiresAt
}

export function getRefreshToken(): string | null {
  try {
    return sessionStorage.getItem(REFRESH_KEY)
  } catch {
    return null
  }
}

/** Stores a new token pair from login or refresh. */
export function setTokens(tokens: TokenPair) {
  accessToken = tokens.accessToken
  accessExpiresAt = Date.now() + tokens.expiresIn * 1000
  writeRefreshToken(tokens.refreshToken)
}

export function clearTokens() {
  accessToken = null
  accessExpiresAt = 0
  writeRefreshToken(null)
}

/** Clears the tokens and tells listeners (the current-user provider) why. */
export function endSession(reason: SessionEndReason) {
  clearTokens()
  for (const listener of listeners) listener(reason)
}

/** Subscribe to session ends. Returns the unsubscribe function. */
export function onSessionEnd(listener: SessionEndListener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
