import { describe, expect, it } from 'vitest'
import { nextPollDelay, processingSteps, statusPath, stopsPolling } from './processing'

describe('statusPath', () => {
  it('skips Diarizing and Awaiting speaker mapping for a live meeting', () => {
    expect(statusPath('LIVE')).toEqual(['RECORDED', 'QUEUED', 'TRANSCRIBING', 'ANALYZING', 'READY'])
    expect(statusPath('LIVE')).not.toContain('DIARIZING')
    expect(statusPath('LIVE')).not.toContain('AWAITING_SPEAKER_MAPPING')
  })

  it('includes diarization and speaker mapping for an upload', () => {
    expect(statusPath('UPLOAD')).toEqual([
      'UPLOADED',
      'QUEUED',
      'TRANSCRIBING',
      'DIARIZING',
      'AWAITING_SPEAKER_MAPPING',
      'ANALYZING',
      'READY',
    ])
  })
})

describe('processingSteps', () => {
  const states = (steps: ReturnType<typeof processingSteps>) => steps.map((s) => s.state)

  it('marks earlier steps done and the current one current', () => {
    expect(states(processingSteps('UPLOAD', 'DIARIZING'))).toEqual([
      'done',
      'done',
      'done',
      'current',
      'pending',
      'pending',
      'pending',
    ])
  })

  it('marks every step done when ready', () => {
    expect(states(processingSteps('LIVE', 'READY'))).toEqual([
      'done',
      'done',
      'done',
      'done',
      'done',
    ])
  })

  it('marks the failed step when the server names it', () => {
    expect(states(processingSteps('UPLOAD', 'FAILED', 'transcribe'))).toEqual([
      'done',
      'done',
      'failed',
      'pending',
      'pending',
      'pending',
      'pending',
    ])
  })

  it('marks nothing as failed when the stage is unknown', () => {
    expect(states(processingSteps('LIVE', 'FAILED', null))).not.toContain('failed')
  })
})

describe('stopsPolling', () => {
  it('stops when ready, failed or waiting for speaker mapping', () => {
    expect(stopsPolling('READY')).toBe(true)
    expect(stopsPolling('FAILED')).toBe(true)
    expect(stopsPolling('AWAITING_SPEAKER_MAPPING')).toBe(true)
    expect(stopsPolling('TRANSCRIBING')).toBe(false)
    expect(stopsPolling('QUEUED')).toBe(false)
  })
})

describe('every status on both paths', () => {
  const cases = (['LIVE', 'UPLOAD'] as const).flatMap((source) =>
    statusPath(source).map((status, index) => ({ source, status, index })),
  )

  it.each(cases)(
    '$source at $status: earlier steps done, later ones pending',
    ({ source, status, index }) => {
      const steps = processingSteps(source, status)
      steps.forEach((step, i) => {
        const expected =
          status === 'READY' || i < index ? 'done' : i === index ? 'current' : 'pending'
        expect(step.state, step.status).toBe(expected)
      })
      expect(steps.filter((s) => s.state === 'failed')).toHaveLength(0)
    },
  )

  it('moves forward only: each path visits every status once, in order', () => {
    for (const source of ['LIVE', 'UPLOAD'] as const) {
      const path = statusPath(source)
      expect(new Set(path).size).toBe(path.length)
      expect(path.at(-1)).toBe('READY')
      expect(path).not.toContain('FAILED')
    }
  })

  it('waits for people only on the upload path', () => {
    const waits = (source: 'LIVE' | 'UPLOAD') => statusPath(source).filter(stopsPolling)
    expect(waits('LIVE')).toEqual(['READY'])
    expect(waits('UPLOAD')).toEqual(['AWAITING_SPEAKER_MAPPING', 'READY'])
  })
})

describe('nextPollDelay', () => {
  it('waits half as long again each time nothing changes, up to the maximum', () => {
    expect(nextPollDelay(5000, false, 5000)).toBe(7500)
    expect(nextPollDelay(7500, false, 5000)).toBe(11250)
    expect(nextPollDelay(25000, false, 5000)).toBe(30000)
    expect(nextPollDelay(30000, false, 5000)).toBe(30000)
  })

  it('starts again from the first wait when the status changes', () => {
    expect(nextPollDelay(30000, true, 5000)).toBe(5000)
  })
})
