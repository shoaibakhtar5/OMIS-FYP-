import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Role } from '../types'
import AppLayout from './AppLayout'
import { homePathForRole } from './navigation'

function renderLayout(role: Role) {
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<AppLayout userName="Ayesha Khan" role={role} />}>
          <Route index element={<p>Page content</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  return within(screen.getByRole('navigation', { name: 'Main' }))
}

describe('AppLayout', () => {
  it('renders the page inside the layout with the user and role', () => {
    renderLayout('CEO')
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument()
    expect(screen.getByText('CEO')).toBeInTheDocument()
  })

  /**
   * Menu items by role, in order: SDS Table 51 with the platform model
   * (docs/ISSUES.md). Upload recording has its own item for managers.
   */
  const MENUS: [Role, string[]][] = [
    [
      'CEO',
      [
        'Dashboard',
        'Meetings',
        'Upload recording',
        'Review queue',
        'Search',
        'Users',
        'Organization settings',
        'Notifications',
        'Profile',
      ],
    ],
    [
      'PROJECT_MANAGER',
      [
        'Dashboard',
        'Meetings',
        'Schedule meeting',
        'Upload recording',
        'Review queue',
        'My tasks',
        'Search',
        'Notifications',
        'Profile',
      ],
    ],
    [
      'HR_MANAGER',
      [
        'Dashboard',
        'Meetings',
        'Schedule meeting',
        'Upload recording',
        'Review queue',
        'My tasks',
        'Search',
        'Users',
        'Notifications',
        'Profile',
      ],
    ],
    ['EMPLOYEE', ['Dashboard', 'Meetings', 'My tasks', 'Search', 'Notifications', 'Profile']],
    ['SUPER_ADMIN', ['Organizations', 'Audit log', 'Profile']],
  ]

  it.each(MENUS)('shows the %s menu from the design', (role, expected) => {
    const nav = renderLayout(role)
    expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual(expected)
  })

  it('never shows meeting links to the Super Admin', () => {
    const nav = renderLayout('SUPER_ADMIN')
    expect(nav.queryByRole('link', { name: 'Meetings' })).not.toBeInTheDocument()
    expect(nav.queryByRole('link', { name: 'Search' })).not.toBeInTheDocument()
    expect(nav.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
  })

  it('shows the notifications bell to organization users only', () => {
    renderLayout('SUPER_ADMIN')
    expect(screen.queryByRole('link', { name: /Notifications/ })).not.toBeInTheDocument()
  })
})

describe('homePathForRole', () => {
  it.each<Role>(['CEO', 'EMPLOYEE', 'HR_MANAGER'])('sends %s to the dashboard', (role) => {
    expect(homePathForRole(role)).toBe('/dashboard')
  })

  it('sends the platform Super Admin to the organizations list', () => {
    expect(homePathForRole('SUPER_ADMIN')).toBe('/platform/organizations')
  })
})

describe('AppLayout header (UI-01)', () => {
  it('shows the organization name when the profile has it', () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route
            element={
              <AppLayout userName="Ayesha Khan" organizationName="Nexora Technologies" role="CEO" />
            }
          >
            <Route index element={<p>Page content</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('banner')).getByText('Nexora Technologies')).toBeInTheDocument()
  })
})

describe('AppLayout keyboard use', () => {
  it('offers a skip link to the page content first', () => {
    renderLayout('EMPLOYEE')
    const skip = screen.getByRole('link', { name: 'Skip to main content' })
    expect(skip).toHaveAttribute('href', '#main-content')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
    // It comes before every menu link in the tab order.
    const links = screen.getAllByRole('link')
    expect(links[0]).toBe(skip)
  })

  it('closes the slide-in menu with Escape', () => {
    renderLayout('EMPLOYEE')
    fireEvent.click(screen.getByRole('button', { name: /menu/i }))
    expect(document.querySelector('div[aria-hidden="true"]')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('div[aria-hidden="true"]')).toBeNull()
  })
})
