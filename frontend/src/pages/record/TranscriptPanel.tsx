import { useEffect, useRef, useState } from 'react'
import Avatar from '../../components/Avatar/Avatar'
import Badge from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import MachineTag from '../../components/MachineTag/MachineTag'
import Notice from '../../components/Notice/Notice'
import { formatOffset, segmentSpeaker, textDirection } from '../../lib/transcript'
import {
  LANGUAGE_LABELS,
  type RecordingSource,
  type TranscriptSegment,
  type UserRef,
} from '../../types'
import styles from './record.module.css'

/** Passages shown at first, and added by each "Show more" (UI-11). */
export const PASSAGES_PER_STEP = 100

export interface Highlight {
  /** What the passages are the source of, e.g. a decision. */
  label: string
  segmentIds: string[]
}

interface TranscriptPanelProps {
  segments: TranscriptSegment[]
  people: UserRef[]
  source: RecordingSource
  highlight: Highlight | null
  onClearHighlight: () => void
  /** Plays the recording from this passage; the time becomes a button. */
  onPlayFrom?: (segment: TranscriptSegment) => void
}

/**
 * The transcript (SC-07). Live meetings show each person's name from their
 * own track; uploads show voice labels until the organizer maps them.
 * Text is never edited (BR-13).
 */
export default function TranscriptPanel({
  segments,
  people,
  source,
  highlight,
  onClearHighlight,
  onPlayFrom,
}: TranscriptPanelProps) {
  const firstHighlighted = useRef<HTMLLIElement | null>(null)
  const [shown, setShown] = useState(PASSAGES_PER_STEP)

  // Bring the first source passage into view when a highlight is chosen.
  useEffect(() => {
    firstHighlighted.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [highlight])

  const highlighted = new Set(highlight?.segmentIds ?? [])
  const firstId = segments.find((segment) => highlighted.has(segment.id))?.id
  // A source passage further down is always shown, so its link can scroll to it.
  const lastSource = segments.findLastIndex((segment) => highlighted.has(segment.id))
  const visible = segments.slice(0, Math.max(shown, lastSource + 1))

  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <p className={styles.muted}>
          {source === 'LIVE'
            ? 'Every passage is attributed to the person who spoke, from their own recording track.'
            : 'The voices were separated automatically. Names marked “unconfirmed” were not checked by the organizer.'}
        </p>
        <MachineTag />
      </div>

      {highlight && (
        <Notice tone="info">
          Showing the passages behind “{highlight.label}”.{' '}
          <Button variant="ghost" size="sm" onClick={onClearHighlight}>
            Clear highlight
          </Button>
        </Notice>
      )}

      {segments.length === 0 ? (
        <p className={styles.muted}>The transcript is empty.</p>
      ) : (
        <ol className={styles.transcript}>
          {visible.map((segment) => {
            const speaker = segmentSpeaker(segment, people, source)
            const { dir, lang } = textDirection(segment.language)
            const isSource = highlighted.has(segment.id)
            return (
              <li
                key={segment.id}
                ref={segment.id === firstId ? firstHighlighted : undefined}
                className={isSource ? `${styles.segment} ${styles.source}` : styles.segment}
                aria-current={isSource ? 'true' : undefined}
                data-testid={`segment-${segment.id}`}
              >
                {onPlayFrom ? (
                  <button
                    type="button"
                    className={`${styles.time} ${styles.timeButton}`}
                    onClick={() => onPlayFrom(segment)}
                    aria-label={`Play from ${formatOffset(segment.startMs)}`}
                  >
                    ▶ {formatOffset(segment.startMs)}
                  </button>
                ) : (
                  <span className={styles.time}>{formatOffset(segment.startMs)}</span>
                )}
                <span className={styles.speaker}>
                  <Avatar name={speaker.name} size={28} />
                  <span>
                    <span className={styles.speakerName}>{speaker.name}</span>
                    {!speaker.confirmed && <span className={styles.unconfirmed}>unconfirmed</span>}
                  </span>
                </span>
                <p className={styles.text} dir={dir} lang={lang}>
                  {segment.text}
                </p>
                <span className={styles.flags}>
                  {segment.language && segment.language !== 'en' && (
                    <Badge tone="neutral">{LANGUAGE_LABELS[segment.language]}</Badge>
                  )}
                  {segment.isOverlap && <Badge tone="warning">Overlap</Badge>}
                  {segment.lowConfidence && <Badge tone="warning">Low confidence</Badge>}
                  {isSource && <span className="visually-hidden">(source passage)</span>}
                </span>
              </li>
            )
          })}
        </ol>
      )}

      {visible.length < segments.length && (
        <div className={styles.moreRow}>
          <span className={styles.muted}>
            Showing {visible.length} of {segments.length} passages
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShown(visible.length + PASSAGES_PER_STEP)}
          >
            Show more passages
          </Button>
        </div>
      )}
    </div>
  )
}
