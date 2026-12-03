import { describe, expect, it } from 'vitest'
import { canOpenUrl, landingPath } from './landing'

describe('landingPath', () => {
  it('returns to the asked-for page when the role may open it', () => {
    expect(landingPath('PROJECT_MANAGER', '/meetings/m-1')).toBe('/meetings/m-1')
  })

  it('falls back to the home page for pages the role cannot open', () => {
    expect(landingPath('SUPER_ADMIN', '/meetings/m-1')).toBe('/platform/organizations')
    expect(landingPath('EMPLOYEE', '/admin/users')).toBe('/dashboard')
    expect(landingPath('CEO', '/does-not-exist')).toBe('/dashboard')
    expect(landingPath('CEO')).toBe('/dashboard')
  })

  it('matches routes with parameters', () => {
    expect(canOpenUrl('/meetings/m-2/speakers', 'CEO')).toBe(true)
    expect(canOpenUrl('/meetings/m-2/speakers', 'EMPLOYEE')).toBe(false)
  })
})
