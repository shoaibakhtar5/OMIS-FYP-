import { useCallback, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { getMeeting, getTranscript, listSpeakers, saveSpeakerMapping } from '../../api/meetings'
import Button from '../../components/Button/Button'
import Notice from '../../components/Notice/Notice'
import ProcessingStatus from '../../components/ProcessingStatus/ProcessingStatus'
import RecordingPlayer, {
  type PlayerHandle,
} from '../../components/RecordingPlayer/RecordingPlayer'
import Select from '../../components/Select/Select'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { formatOffset, speakerLabelName, textDirection } from '../../lib/transcript'
import type { Meeting, SpeakerSummary, TranscriptSegment } from '../../types'
import styles from './record.module.css'
import LoadError from '../LoadError'

/** Select value for "this voice is not a participant". */
const UNKNOWN = '__unknown'

function minutes(seconds: number) {
  const m = Math.round(seconds / 60)
  return m < 1 ? 'Under a minute of speech' : `${m} min of speech`
}

interface MappingFormProps {
  meeting: Meeting
  speakers: SpeakerSummary[]
  segments: TranscriptSegment[]
}

/** One row per voice: sample passages and a participant to choose (UC-14). */
function MappingForm({ meeting, speakers, segments }: MappingFormProps) {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      speakers.map((s) => [s.label, s.confirmed ? (s.userId ?? UNKNOWN) : (s.userId ?? '')]),
    ),
  )
  const [missing, setMissing] = useState<string[]>([])
  const [saving, setSaving] = useState<'confirm' | 'skip' | null>(null)
  const [error, setError] = useState('')
  const player = useRef<PlayerHandle>(null)
  const recordingId = meeting.recording?.id

  const people = [
    meeting.organizer,
    ...meeting.participants.filter((p) => p.id !== meeting.organizer.id),
  ]
  const options = [
    ...people.map((p) => ({ value: p.id, label: p.name })),
    { value: UNKNOWN, label: 'Unknown (not a participant)' },
  ]

  async function save(skip: boolean) {
    setError('')
    if (!skip) {
      const empty = speakers.filter((s) => !choices[s.label]).map((s) => s.label)
      setMissing(empty)
      if (empty.length) return
    }
    setSaving(skip ? 'skip' : 'confirm')
    try {
      await saveSpeakerMapping(meeting.id, {
        skip,
        mappings: skip
          ? []
          : speakers.map((s) => ({
              label: s.label,
              userId: choices[s.label] === UNKNOWN ? null : choices[s.label],
            })),
      })
      showToast(
        skip
          ? 'Mapping skipped. The speaker names stay unconfirmed.'
          : 'Speakers saved. The analysis runs now.',
        'success',
      )
      navigate(`/meetings/${meeting.id}`)
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save. Try again.')
      setSaving(null)
    }
  }

  return (
    <>
      <Notice tone="info">
        The system found {speakers.length} {speakers.length === 1 ? 'voice' : 'voices'}. Play or
        read the samples and choose who it is. If you skip, the names stay unconfirmed and task
        owners come only from names said in the meeting.
      </Notice>
      {error && <Notice tone="danger">{error}</Notice>}
      {recordingId && (
        <RecordingPlayer recordingId={recordingId} label="Uploaded recording" ref={player} />
      )}

      <div className={styles.card}>
        <table className={styles.mappingTable}>
          <thead>
            <tr>
              <th scope="col">Voice</th>
              <th scope="col">Samples</th>
              <th scope="col">Participant</th>
            </tr>
          </thead>
          <tbody>
            {speakers.map((speaker) => {
              const name = speakerLabelName(speaker.label)
              const samples = segments.filter((s) => speaker.sampleSegmentIds.includes(s.id))
              return (
                <tr key={speaker.label}>
                  <td>
                    <span className={styles.voiceName}>{name}</span>
                    <span className={styles.muted}>{minutes(speaker.speechSeconds)}</span>
                  </td>
                  <td>
                    <ul className={styles.samples}>
                      {samples.map((sample) => {
                        const { dir, lang } = textDirection(sample.language)
                        return (
                          <li key={sample.id} className={styles.sample}>
                            {recordingId ? (
                              <button
                                type="button"
                                className={`${styles.time} ${styles.timeButton}`}
                                onClick={() => player.current?.playFrom(sample.startMs)}
                                aria-label={`Play ${name} at ${formatOffset(sample.startMs)}`}
                              >
                                ▶ {formatOffset(sample.startMs)}
                              </button>
                            ) : (
                              <span className={styles.time}>{formatOffset(sample.startMs)}</span>
                            )}
                            <q dir={dir} lang={lang}>
                              {sample.text}
                            </q>
                          </li>
                        )
                      })}
                    </ul>
                  </td>
                  <td>
                    <Select
                      label={`Who is ${name}?`}
                      placeholder="Choose a participant…"
                      options={options}
                      value={choices[speaker.label] ?? ''}
                      error={
                        missing.includes(speaker.label)
                          ? 'Choose a participant or Unknown.'
                          : undefined
                      }
                      onChange={(event) => {
                        const value = event.target.value
                        setChoices((current) => ({ ...current, [speaker.label]: value }))
                        setMissing((current) => current.filter((l) => l !== speaker.label))
                      }}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className={styles.muted}>
        Two voices may be the same person, so one participant can be chosen twice.
      </p>

      <div className={styles.actions}>
        <Button
          loading={saving === 'confirm'}
          disabled={saving !== null}
          onClick={() => void save(false)}
        >
          Confirm and continue
        </Button>
        <Button
          variant="secondary"
          loading={saving === 'skip'}
          disabled={saving !== null}
          onClick={() => void save(true)}
        >
          Skip mapping
        </Button>
      </div>
    </>
  )
}

/** SC-08 Speaker mapping, for uploaded recordings only (UC-14, BR-19). */
export default function SpeakerMappingPage() {
  const { meetingId = '' } = useParams()
  const { user } = useCurrentUser()
  const loadMeeting = useCallback(() => getMeeting(meetingId), [meetingId])
  const meeting = useAsync(loadMeeting)
  const m = meeting.data

  // Voices and samples only load while the upload waits for its mapping: the
  // server refuses a correction after that (UC-11 1.a, docs/ISSUES.md #26).
  const ready =
    !!m &&
    m.organizer.id === user?.id &&
    m.recording?.source === 'UPLOAD' &&
    m.recording.status === 'AWAITING_SPEAKER_MAPPING'
  const loadVoices = useCallback(
    async () =>
      ready
        ? Promise.all([listSpeakers(meetingId), getTranscript(meetingId)])
        : Promise.resolve(null),
    [ready, meetingId],
  )
  const voices = useAsync(loadVoices)

  if (!user) return null

  let body
  if (meeting.error || voices.error) {
    const error = meeting.error ?? voices.error
    body = (
      <LoadError error={error} fallback="Could not load the speakers. Try again in a moment." />
    )
  } else if (!m) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (m.organizer.id !== user.id) {
    body = <Notice tone="danger">Only the organizer of this meeting can match the speakers.</Notice>
  } else if (!m.recording) {
    body = <Notice tone="info">This meeting has no recording yet.</Notice>
  } else if (m.recording.source === 'LIVE') {
    body = (
      <Notice tone="info">
        Live meetings need no speaker mapping: each person is recorded on their own track, so every
        passage already has the right name.{' '}
        <Link to={`/meetings/${m.id}`}>Open the meeting record</Link>
      </Notice>
    )
  } else if (m.recording.status === 'READY') {
    body = (
      <Notice tone="info">
        The speakers of this recording are already matched. Correcting them after the analysis is
        not available yet. <Link to={`/meetings/${m.id}`}>Open the meeting record</Link>
      </Notice>
    )
  } else if (!ready) {
    body = (
      <>
        <Notice tone="info">
          Speakers can be matched once the recording has been separated by voice.
        </Notice>
        <ProcessingStatus recordingId={m.recording.id} canManage />
      </>
    )
  } else if (!voices.data) {
    body = (
      <p className={styles.muted} role="status">
        Loading the voices…
      </p>
    )
  } else {
    const [speakers, transcript] = voices.data
    body = <MappingForm meeting={m} speakers={speakers} segments={transcript.items} />
  }

  return (
    <div className={styles.page}>
      <header className={styles.headerMain}>
        <p className={styles.eyebrow}>{m ? `${m.title} · Uploaded recording` : 'Meetings'}</p>
        <h1 className={styles.title}>Who is speaking?</h1>
      </header>
      {body}
    </div>
  )
}
