import { Navigate, Outlet, useLocation } from 'react-router-dom'

import AuthLoading from '../components/AuthLoading'
import { useAuth } from './useAuth'

/** Allows only signed-in users; remember where they were going after login. */
export function RequireAuth() {
  const { user, status } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <AuthLoading />
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return <Outlet />
}

/** Restricts a route to the signed-in owner of the pharmacy. */
export function RequireOwner() {
  const { user } = useAuth()

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (user.role !== 'owner') {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}

/** Keeps signed-in users away from the login and registration pages. */
export function PublicOnly() {
  const { user, status } = useAuth()

  if (status === 'loading') {
    return <AuthLoading label="در حال بررسی نشست شما..." />
  }

  if (user) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
