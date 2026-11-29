import { describe, expect, it } from 'vitest'
import { buildPath, buildQuery, ENDPOINTS } from './endpoints'

const all = Object.entries(ENDPOINTS)

describe('endpoint list', () => {
  it('has a unique method and path for every endpoint', () => {
    const keys = all.map(([, e]) => `${e.method} ${e.path}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('only leaves login, register and refresh public', () => {
    const publicNames = all.filter(([, e]) => e.access === 'PUBLIC').map(([name]) => name)
    expect(publicNames.sort()).toEqual(['login', 'refresh', 'register'])
  })

  it.each(['SUPER_ADMIN', 'HR_MANAGER'] as const)(
    'never gives %s access to meeting content',
    (role) => {
      const content = all.filter(([, e]) => e.path.startsWith('/meetings') || e.path === '/search')
      for (const [name, e] of content) {
        expect(e.access, name).not.toContain(role)
      }
    },
  )

  it('keeps task review for reviewers only', () => {
    expect(ENDPOINTS.approveTask.access).toEqual(['CEO', 'PROJECT_MANAGER'])
    expect(ENDPOINTS.rejectTask.access).toEqual(['CEO', 'PROJECT_MANAGER'])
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
