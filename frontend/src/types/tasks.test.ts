import { describe, expect, it } from 'vitest'
import { canTransition, TASK_STATUS_LABELS, TASK_TRANSITIONS, type TaskStatus } from './tasks'

const STATUSES = Object.keys(TASK_STATUS_LABELS) as TaskStatus[]

/** The workflow from the design, written out pair by pair. */
const ALLOWED: [TaskStatus, TaskStatus][] = [
  ['SUGGESTED', 'APPROVED'],
  ['SUGGESTED', 'REJECTED'],
  ['APPROVED', 'IN_PROGRESS'],
  ['APPROVED', 'COMPLETED'],
  ['IN_PROGRESS', 'COMPLETED'],
  ['COMPLETED', 'IN_PROGRESS'],
]

const isAllowed = (from: TaskStatus, to: TaskStatus) =>
  ALLOWED.some(([a, b]) => a === from && b === to)

const FORBIDDEN = STATUSES.flatMap((from) =>
  STATUSES.filter((to) => !isAllowed(from, to)).map((to): [TaskStatus, TaskStatus] => [from, to]),
)

describe('TASK_TRANSITIONS', () => {
  it('has an entry for every status', () => {
    expect(Object.keys(TASK_TRANSITIONS).sort()).toEqual([...STATUSES].sort())
  })

  it('lists exactly the allowed transitions', () => {
    const listed = STATUSES.flatMap((from) => TASK_TRANSITIONS[from].map((to) => [from, to]))
    expect(listed).toHaveLength(ALLOWED.length)
    expect(listed).toEqual(expect.arrayContaining(ALLOWED))
  })

  it('makes Rejected final', () => {
    expect(TASK_TRANSITIONS.REJECTED).toEqual([])
  })
})

describe('canTransition', () => {
  it.each(ALLOWED)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true)
  })

  // Every other pair (19 of the 25), including staying in the same status.
  it.each(FORBIDDEN)('blocks %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false)
  })

  it('never skips the review step', () => {
    expect(canTransition('SUGGESTED', 'IN_PROGRESS')).toBe(false)
    expect(canTransition('SUGGESTED', 'COMPLETED')).toBe(false)
  })

  it('never goes back to Suggested', () => {
    for (const from of STATUSES) expect(canTransition(from, 'SUGGESTED')).toBe(false)
  })
})
