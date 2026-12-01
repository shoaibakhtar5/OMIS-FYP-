import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { TranscriptSegment } from '../../types'
import TranscriptPanel, { PASSAGES_PER_STEP } from './TranscriptPanel'

const segments: TranscriptSegment[] = Array.from({ length: 250 }, (_, i) => ({
  id: `s-${i + 1}`,
  meetingId: 'm-x',
  seq: i + 1,
  startMs: i * 5000,
  endMs: i * 5000 + 4000,
  text: `Passage ${i + 1}`,
  language: 'en',
  speakerUserId: 'u-pm',
  speakerLabel: null,
  speakerConfirmed: true,
  confidence: 0.9,
  lowConfidence: false,
  isOverlap: false,
}))

const people = [{ id: 'u-pm', name: 'Bilal Ahmed' }]

function passages() {
  return screen.getAllByText(/^Passage \d+$/)
}

describe('TranscriptPanel (SC-07, UI-11)', () => {
  it('shows a long transcript in steps of 100 passages', () => {
    render(
      <TranscriptPanel
        segments={segments}
        people={people}
        source="LIVE"
        highlight={null}
        onClearHighlight={() => {}}
      />,
    )
    expect(passages()).toHaveLength(PASSAGES_PER_STEP)
    expect(screen.getByText('Showing 100 of 250 passages')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Show more passages' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show more passages' }))
    expect(passages()).toHaveLength(250)
    expect(screen.queryByRole('button', { name: 'Show more passages' })).toBeNull()
  })

  it('always shows a highlighted source passage, even far down', () => {
    render(
      <TranscriptPanel
        segments={segments}
        people={people}
        source="LIVE"
        highlight={{ label: 'A decision', segmentIds: ['s-230'] }}
        onClearHighlight={() => {}}
      />,
    )
    expect(screen.getByText('Passage 230')).toBeInTheDocument()
    expect(screen.getByText('Showing 230 of 250 passages')).toBeInTheDocument()
  })
})
