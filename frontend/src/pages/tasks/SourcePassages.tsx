import { useCallback, useRef } from 'react'
import { getMeeting, getTranscript } from '../../api/meetings'
import Button from '../../components/Button/Button'
import RecordingPlayer, {
  type PlayerHandle,
} from '../../components/RecordingPlayer/RecordingPlayer'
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

/**
 * The transcript passages a task was taken from (FR-TM-16), each with a
 * button that plays the recording from that passage (SC-09).
 */
export default function SourcePassages({ meetingId, segmentIds, people }: SourcePassagesProps) {
  const load = useCallback(
    () => Promise.all([getTranscript(meetingId), getMeeting(meetingId)]),
    [meetingId],
  )
  const source = useAsync(load)
  const player = useRef<PlayerHandle>(null)

  if (segmentIds.length === 0) {
    return <p className={styles.muted}>Added by a reviewer, so there is no source passage.</p>
  }
  if (source.error) {
    return <p className={styles.muted}>The source passage could not be loaded.</p>
  }
  if (!source.data) {
    return (
      <p className={styles.muted} role="status">
        Loading the source…
      </p>
    )
  }

  const [transcript, meeting] = source.data
  const recordingId = meeting.recording?.id
  const passages = transcript.items.filter((s) => segmentIds.includes(s.id))
  return (
    <div className={styles.sourceBlock}>
      {recordingId && (
        <RecordingPlayer recordingId={recordingId} label="Source recording" ref={player} />
      )}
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
                {recordingId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => player.current?.playFrom(segment.startMs)}
                    aria-label={`Play the passage at ${formatOffset(segment.startMs)}`}
                  >
                    ▶ Play
                  </Button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
