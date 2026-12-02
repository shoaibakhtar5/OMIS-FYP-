import { describe, expect, it } from 'vitest'
import { buildPath, buildQuery, ENDPOINTS } from './endpoints'

const all = Object.entries(ENDPOINTS)

describe('endpoint list', () => {
  it('has a unique method and path for every endpoint', () => {
    const keys = all.map(([, e]) => `${e.method} ${e.path}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('leaves only the public endpoints of Appendix F open', () => {
    const publicNames = all.filter(([, e]) => e.access === 'PUBLIC').map(([name]) => name)
    expect(publicNames.sort()).toEqual([
      'confirmPasswordReset',
      'login',
      'refresh',
      'requestOrganizationAccess',
      'requestPasswordReset',
    ])
  })

  it('keeps every endpoint under its Appendix F id', () => {
    for (const [name, e] of all) expect(e.ep, name).toMatch(/^EP-(0[1-9]|[1-3]\d|4[0-8])$/)
  })

  it('never gives the Super Admin access to meeting content (BR-07)', () => {
    const content = all.filter(([, e]) => e.path.startsWith('/meetings') || e.path === '/search')
    for (const [name, e] of content) {
      expect(e.access, name).not.toContain('SUPER_ADMIN')
    }
  })

  it('keeps task review for manager roles (organizer or CEO per meeting)', () => {
    const managers = ['CEO', 'PROJECT_MANAGER', 'HR_MANAGER', 'MARKETING_MANAGER']
    expect(ENDPOINTS.approveTask.access).toEqual(managers)
    expect(ENDPOINTS.rejectTask.access).toEqual(managers)
  })
})

describe('buildPath and buildQuery', () => {
  it('fills and encodes path parameters', () => {
    expect(buildPath('/meetings/{id}/tasks', { id: 'm 1' })).toBe('/meetings/m%201/tasks')
  })

  it('throws when a path parameter is missing', () => {
    expect(() => buildPath('/meetings/{id}')).toThrow('id')
  })

  it('skips empty query values', () => {
    expect(buildQuery({ mine: true, status: undefined, q: '' })).toBe('?mine=true')
    expect(buildQuery(undefined)).toBe('')
  })
})
