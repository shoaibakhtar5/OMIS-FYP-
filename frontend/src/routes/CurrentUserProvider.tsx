import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { login, logout, restoreSession } from '../api/auth'
import { onSessionEnd } from '../api/tokens'
import { updateProfile } from '../api/users'
import { MOCK_USERS } from '../mocks/users'
import type { Role, UpdateProfileRequest, User } from '../types'
import { CurrentUserContext } from './currentUserContext'

interface CurrentUserProviderProps {
  children: ReactNode
  /** Start signed in as this user and skip restoring a session (used by tests). */
  initialUser?: User | null
}

/*
  Holds the signed-in user for the whole app.
  - On load it restores a saved session from the refresh token.
  - It listens for the session ending (logout, expiry, or a suspended
    organization) so every page reacts and the route guard redirects to
    /login, where the reason is shown.
*/
export default function CurrentUserProvider({ children, initialUser }: CurrentUserProviderProps) {
  const skipRestore = initialUser !== undefined
  const [user, setUser] = useState<User | null>(initialUser ?? null)
  const [checking, setChecking] = useState(!skipRestore)
  const [endReason, setEndReason] = useState<'expired' | 'suspended' | null>(null)

  useEffect(() => {
    return onSessionEnd((reason) => {
      setUser(null)
      setEndReason(reason === 'logout' ? null : reason)
    })
  }, [])

  useEffect(() => {
    if (skipRestore) return
    let active = true
    restoreSession()
      .then((restored) => {
        if (active && restored) setUser(restored)
      })
      .finally(() => {
        if (active) setChecking(false)
      })
    return () => {
      active = false
    }
  }, [skipRestore])

  const signIn = useCallback(async (email: string, password: string) => {
    const signedIn = await login(email, password)
    setUser(signedIn)
    setEndReason(null)
    return signedIn
  }, [])

  const saveProfile = useCallback(async (changes: UpdateProfileRequest) => {
    const saved = await updateProfile(changes)
    if (changes.newPassword) {
      // The server signs out every session when the password changes (it
      // revokes the refresh tokens), so sign in again to keep this one.
      const signedIn = await login(saved.email, changes.newPassword)
      setUser(signedIn)
      return signedIn
    }
    // Store a copy so React sees a new object and the top bar shows the new name.
    setUser({ ...saved })
    return saved
  }, [])

  const signOut = useCallback(async () => {
    await logout()
    setUser(null)
  }, [])

  const switchRole = useCallback(
    async (role: Role) => {
      // Mock users accept any password.
      await signIn(MOCK_USERS[role].email, 'mock-password')
    },
    [signIn],
  )

  const value = useMemo(
    () => ({ user, checking, endReason, signIn, saveProfile, signOut, switchRole }),
    [user, checking, endReason, signIn, saveProfile, signOut, switchRole],
  )

  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>
}
