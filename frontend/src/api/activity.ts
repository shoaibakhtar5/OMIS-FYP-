/*
  User activity for the 30-minute inactivity rule (NFR-SEC-14).
  Only what the user does counts: clicks, typing, scrolling, touch. Polling
  and other background requests do not keep a session alive.
*/

/** Same as INACTIVITY_TIMEOUT_MINUTES on the server. */
export const IDLE_LIMIT_MS = 30 * 60_000

/** The warning appears this long before the sign-out (at 28 minutes). */
export const IDLE_WARNING_MS = 2 * 60_000

let lastActivityAt = Date.now()

export function noteActivity() {
  lastActivityAt = Date.now()
}

export function getLastActivity() {
  return lastActivityAt
}

/** Milliseconds since the user last did something. */
export function idleMs() {
  return Date.now() - lastActivityAt
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

/** Starts listening for user activity. Called once when the app starts. */
export function trackActivity(target: Window = window) {
  for (const name of ACTIVITY_EVENTS) {
    target.addEventListener(name, noteActivity, { passive: true, capture: true })
  }
}
