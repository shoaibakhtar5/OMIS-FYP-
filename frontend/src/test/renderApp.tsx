import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import ToastProvider from '../components/Toast/ToastProvider'
import AppRoutes from '../routes/AppRoutes'
import CurrentUserProvider from '../routes/CurrentUserProvider'
import type { User } from '../types'

/**
 * Renders the whole app at a path, like main.tsx does.
 * Pass a user to start signed in; leave it out to start signed out.
 */
export function renderApp(path: string, user: User | null = null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CurrentUserProvider initialUser={user}>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </CurrentUserProvider>
    </MemoryRouter>,
  )
}
