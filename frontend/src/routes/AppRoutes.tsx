import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { MOCK_FLAGS } from '../api/config'
import { useCurrentUser } from '../hooks/useCurrentUser'
import AppLayout from '../layouts/AppLayout'
import IdleWarning from '../layouts/IdleWarning'
import { homePathForRole } from '../layouts/navigation'
import ErrorPage from '../pages/ErrorPage'
import LoginPage from '../pages/LoginPage'
import PlaceholderPage from '../pages/PlaceholderPage'
import RequestAccessPage from '../pages/RequestAccessPage'
import ResetPasswordPage from '../pages/ResetPasswordPage'
import RequireRole from './RequireRole'
import RoleSwitcher from './RoleSwitcher'
import { APP_ROUTES } from './routeTable'

/** The layout for signed-in pages, filled with the current user. */
function SignedInLayout() {
  const { user, signOut } = useCurrentUser()
  if (!user) return null
  return (
    <>
      <AppLayout
        userName={user.name}
        organizationName={user.organizationName ?? undefined}
        role={user.role}
        onLogout={signOut}
        // The switcher signs in as the demo users, so it only works on the mock.
        topBarExtra={MOCK_FLAGS.auth ? <RoleSwitcher /> : undefined}
      />
      <IdleWarning onLogout={() => void signOut()} />
    </>
  )
}

// The landing page and its animation library load only when a visitor opens it,
// so signed-in users never download them.
const LandingPage = lazy(() => import('../pages/landing/LandingPage'))

/** "/" sends signed-in users to their role's home page; visitors see the landing page. */
function HomeRedirect() {
  const { user, checking } = useCurrentUser()
  if (checking) return null
  if (user) return <Navigate to={homePathForRole(user.role)} replace />
  return (
    <Suspense fallback={null}>
      <LandingPage />
    </Suspense>
  )
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/request-access" element={<RequestAccessPage />} />
      {/* Old address of the registration page. */}
      <Route path="/register" element={<Navigate to="/request-access" replace />} />
      {/* Forgot password is a popup on the login page; the old address opens it there. */}
      <Route
        path="/forgot-password"
        element={<Navigate to="/login" replace state={{ forgotPassword: true }} />}
      />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* The B-01 server sends invitation and Super Admin links to /setup-password. */}
      <Route path="/setup-password" element={<ResetPasswordPage />} />

      <Route
        element={
          <RequireRole>
            <SignedInLayout />
          </RequireRole>
        }
      >
        {APP_ROUTES.map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={
              <RequireRole roles={route.roles} otherRolesGoHome={route.otherRolesGoHome}>
                {route.page ? (
                  <route.page />
                ) : (
                  <PlaceholderPage
                    title={route.title}
                    description={route.description}
                    workPackage={route.workPackage}
                  />
                )}
              </RequireRole>
            }
          />
        ))}
      </Route>

      <Route
        path="/unauthorized"
        element={
          <ErrorPage
            code="403"
            title="No access"
            message="Your role does not have access to this page."
          />
        }
      />
      <Route
        path="*"
        element={
          <ErrorPage code="404" title="Page not found" message="This page does not exist." />
        }
      />
    </Routes>
  )
}
