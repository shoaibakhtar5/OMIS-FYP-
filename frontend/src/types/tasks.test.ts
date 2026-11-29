import { describe, expect, it } from 'vitest'
import { canTransition, type TaskStatus } from './tasks'

describe('task status transitions', () => {
  it.each<[TaskStatus, TaskStatus]>([
    ['SUGGESTED', 'APPROVED'],
    ['SUGGESTED', 'REJECTED'],
    ['APPROVED', 'IN_PROGRESS'],
    ['APPROVED', 'COMPLETED'],
    ['IN_PROGRESS', 'COMPLETED'],
    ['COMPLETED', 'IN_PROGRESS'],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true)
  })

  it.each<[TaskStatus, TaskStatus]>([
    ['SUGGESTED', 'IN_PROGRESS'],
    ['SUGGESTED', 'COMPLETED'],
    ['REJECTED', 'APPROVED'],
    ['IN_PROGRESS', 'APPROVED'],
    ['COMPLETED', 'SUGGESTED'],
  ])('blocks %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false)
  })
})
