import { useCallback } from 'react'
import { getTranscript } from '../../api/meetings'
import { useAsync } from '../../hooks/useAsync'
import { formatOffset, segmentSpeaker, textDirection } from '../../lib/transcript'
import type { UserRef } from '../../types'
import styles from './tasks.module.css'

interface SourcePassagesProps {
  meetingId: string
  segmentIds: string[]
  /** People to name the speakers with. */
  people: UserRef[]
}

/** The transcript passages a task was taken from (FR-TM-16). */
export default function SourcePassages({ meetingId, segmentIds, people }: SourcePassagesProps) {
  const load = useCallback(() => getTranscript(meetingId), [meetingId])
  const transcript = useAsync(load)

  if (segmentIds.length === 0) {
    return <p className={styles.muted}>Added by a reviewer, so there is no source passage.</p>
  }
  if (transcript.error) {
    return <p className={styles.muted}>The source passage could not be loaded.</p>
  }
  if (!transcript.data) {
    return (
      <p className={styles.muted} role="status">
        Loading the source…
      </p>
    )
  }

  const passages = transcript.data.items.filter((s) => segmentIds.includes(s.id))
  return (
    <ul className={styles.quotes}>
      {passages.map((segment) => {
        const speaker = segmentSpeaker(segment, people, segment.speakerLabel ? 'UPLOAD' : 'LIVE')
        const { dir, lang } = textDirection(segment.language)
        return (
          <li key={segment.id} className={styles.quote}>
            <q dir={dir} lang={lang}>
              {segment.text}
            </q>
            <span className={styles.quoteMeta}>
              <span className={styles.mono}>{formatOffset(segment.startMs)}</span> · Spoken by{' '}
              {speaker.name}
              {!speaker.confirmed && ' (unconfirmed)'}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
