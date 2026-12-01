import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { login, logout, registerOrganization, restoreSession } from '../api/auth'
import { isRemembered, onSessionEnd } from '../api/tokens'
import { updateProfile } from '../api/users'
import { MOCK_USERS } from '../mocks/users'
import type { RegisterOrganizationRequest, Role, UpdateProfileRequest, User } from '../types'
import { CurrentUserContext } from './currentUserContext'

interface CurrentUserProviderProps {
  children: ReactNode
  /** Start signed in as this user and skip restoring a session (used by tests). */
  initialUser?: User | null
}

/*
  Holds the signed-in user for the whole app.
  - On load it restores a saved session from the refresh token.
  - It listens for the session ending (logout, or expiry when a refresh
    fails) so every page reacts and the route guard redirects to /login.
*/
export default function CurrentUserProvider({ children, initialUser }: CurrentUserProviderProps) {
  const skipRestore = initialUser !== undefined
  const [user, setUser] = useState<User | null>(initialUser ?? null)
  const [checking, setChecking] = useState(!skipRestore)
  const [sessionExpired, setSessionExpired] = useState(false)

  useEffect(() => {
    return onSessionEnd((reason) => {
      setUser(null)
      setSessionExpired(reason === 'expired')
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

  const signIn = useCallback(async (email: string, password: string, remember: boolean) => {
    const signedIn = await login(email, password, remember)
    setUser(signedIn)
    setSessionExpired(false)
    return signedIn
  }, [])

  const register = useCallback(async (input: RegisterOrganizationRequest) => {
    const created = await registerOrganization(input)
    setUser(created)
    setSessionExpired(false)
    return created
  }, [])

  const saveProfile = useCallback(async (changes: UpdateProfileRequest) => {
    const saved = await updateProfile(changes)
    if (changes.newPassword) {
      // The server signs out every session when the password changes (it
      // revokes the refresh tokens), so sign in again to keep this one.
      const signedIn = await login(saved.email, changes.newPassword, isRemembered())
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
      await signIn(MOCK_USERS[role].email, 'mock-password', isRemembered())
    },
    [signIn],
  )

  const value = useMemo(
    () => ({ user, checking, sessionExpired, signIn, register, saveProfile, signOut, switchRole }),
    [user, checking, sessionExpired, signIn, register, saveProfile, signOut, switchRole],
  )

  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>
}
