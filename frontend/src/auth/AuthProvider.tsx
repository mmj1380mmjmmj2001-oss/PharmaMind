import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import {
  getCurrentUser,
  login as loginRequest,
  logout as logoutRequest,
  registerPharmacy,
} from '../lib/api'
import type { LoginPayload, RegisterPayload, User } from '../lib/api'
import { AuthContext } from './auth-context'
import type { AuthStatus, AuthContextValue } from './auth-context'

/**
 * Keeps the signed-in user in memory. The real session lives in an HttpOnly
 * cookie that JavaScript cannot read, so on page load we ask the server who
 * is signed in.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false

    getCurrentUser(controller.signal)
      .then((currentUser) => {
        if (cancelled) return
        setUser(currentUser)
        setStatus('authenticated')
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
        setStatus('anonymous')
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [])

  const login = useCallback(async (payload: LoginPayload) => {
    const signedInUser = await loginRequest(payload)
    setUser(signedInUser)
    setStatus('authenticated')
    return signedInUser
  }, [])

  const register = useCallback(async (payload: RegisterPayload) => {
    const registeredUser = await registerPharmacy(payload)
    setUser(registeredUser)
    setStatus('authenticated')
    return registeredUser
  }, [])

  const logout = useCallback(async () => {
    await logoutRequest()
    setUser(null)
    setStatus('anonymous')
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, register, logout }),
    [user, status, login, register, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
