import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import LandingPage from './LandingPage'

function renderLanding() {
  render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  )
}

describe('LandingPage', () => {
  it('reads the animated headline as one sentence', () => {
    renderLanding()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Turn meetings into meaningful insights' }),
    ).toBeInTheDocument()
  })

  it('links visitors to sign in and to request access', () => {
    renderLanding()
    const signIn = screen.getAllByRole('link', { name: 'Sign in' })
    expect(signIn.every((link) => link.getAttribute('href') === '/login')).toBe(true)
    const start = screen.getAllByRole('link', { name: /Get started|Request access/ })
    expect(start.length).toBeGreaterThan(0)
    expect(start.every((link) => link.getAttribute('href') === '/request-access')).toBe(true)
  })

  it('has a section for every link in the navigation', () => {
    renderLanding()
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    for (const link of within(nav).getAllByRole('link')) {
      const id = link.getAttribute('href')!.slice(1)
      expect(document.getElementById(id), id).not.toBeNull()
    }
  })

  it('switches the role tab and its list', async () => {
    renderLanding()
    fireEvent.click(screen.getByRole('tab', { name: 'HR' }))
    expect(screen.getByRole('tab', { name: 'HR' })).toHaveAttribute('aria-selected', 'true')
    // The old list slides out first, then the new one comes in.
    expect(await screen.findByText('Never sees individuals in that view')).toBeInTheDocument()
  })
})
