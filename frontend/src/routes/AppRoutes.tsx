import { Navigate, Route, Routes } from 'react-router'
import { MOCK_FLAGS } from '../api/config'
import { useCurrentUser } from '../hooks/useCurrentUser'
import AppLayout from '../layouts/AppLayout'
import IdleWarning from '../layouts/IdleWarning'
import { homePathForRole } from '../layouts/navigation'
import ErrorPage from '../pages/ErrorPage'
import ForgotPasswordPage from '../pages/ForgotPasswordPage'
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

/** "/" sends signed-in users to their role's home page, others to login. */
function HomeRedirect() {
  const { user, checking } = useCurrentUser()
  if (checking) return null
  return <Navigate to={user ? homePathForRole(user.role) : '/login'} replace />
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/request-access" element={<RequestAccessPage />} />
      {/* Old address of the registration page. */}
      <Route path="/register" element={<Navigate to="/request-access" replace />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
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
