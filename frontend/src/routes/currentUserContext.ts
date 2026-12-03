import { createContext } from 'react'
import type { Role, UpdateProfileRequest, User } from '../types'

export interface CurrentUserContextValue {
  /** The signed-in user, or null when signed out. */
  user: User | null
  /** True while a saved session is being restored after a page load. */
  checking: boolean
  /**
   * Why the last session ended when it was not a logout: it expired, or the
   * organization was suspended. The login page explains it. Null otherwise.
   */
  endReason: 'expired' | 'suspended' | null
  signIn: (email: string, password: string) => Promise<User>
  /** EP-11: save your own name, department or password and update `user`. */
  saveProfile: (changes: UpdateProfileRequest) => Promise<User>
  signOut: () => Promise<void>
  /** Development only (mock mode): sign in as the mock user of another role. */
  switchRole: (role: Role) => Promise<void>
}

export const CurrentUserContext = createContext<CurrentUserContextValue | null>(null)
