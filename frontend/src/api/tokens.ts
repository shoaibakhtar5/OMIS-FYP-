import type { TokenPair } from '../types'

/*
  Token storage.
  - Access token (30 minutes): memory only, so page scripts cannot read it
    from storage and it is gone when the tab closes.
  - Refresh token (7 days): sessionStorage by default (cleared when the tab
    closes), localStorage when the user ticks "Remember me".
  Storing the refresh token in web storage is a stopgap. Once the backend
  can set it as an httpOnly cookie, only the access token stays here.
*/

const REFRESH_KEY = 'omis-refresh-token'

let accessToken: string | null = null
let accessExpiresAt = 0

export type SessionEndReason = 'logout' | 'expired'
type SessionEndListener = (reason: SessionEndReason) => void
const listeners = new Set<SessionEndListener>()

function readStorage(storage: Storage): string | null {
  try {
    return storage.getItem(REFRESH_KEY)
  } catch {
    return null
  }
}

function writeStorage(storage: Storage, value: string | null) {
  try {
    if (value) storage.setItem(REFRESH_KEY, value)
    else storage.removeItem(REFRESH_KEY)
  } catch {
    // Storage blocked (private mode): the session then lasts until the tab closes.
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
  return readStorage(sessionStorage) ?? readStorage(localStorage)
}

/** True when the refresh token is kept across browser restarts. */
export function isRemembered(): boolean {
  return readStorage(localStorage) !== null
}

/**
 * Stores a new token pair. `remember` picks localStorage over sessionStorage;
 * when left out (e.g. after a refresh) the current choice is kept.
 */
export function setTokens(tokens: TokenPair, remember: boolean = isRemembered()) {
  accessToken = tokens.accessToken
  accessExpiresAt = Date.now() + tokens.expiresIn * 1000
  writeStorage(remember ? localStorage : sessionStorage, tokens.refreshToken)
  writeStorage(remember ? sessionStorage : localStorage, null)
}

export function clearTokens() {
  accessToken = null
  accessExpiresAt = 0
  writeStorage(sessionStorage, null)
  writeStorage(localStorage, null)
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
