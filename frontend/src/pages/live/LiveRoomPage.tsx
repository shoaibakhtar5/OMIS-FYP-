import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { userMessage } from '../../api/errors'
import { endMeeting, getMeeting, issueJoinToken } from '../../api/meetings'
import Avatar from '../../components/Avatar/Avatar'
import Button from '../../components/Button/Button'
import Checkbox from '../../components/Checkbox/Checkbox'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Notice from '../../components/Notice/Notice'
import ProcessingStatus from '../../components/ProcessingStatus/ProcessingStatus'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useCamera } from '../../hooks/useMediaCheck'
import { Icon } from '../../layouts/icons'
import { relationTo } from '../../lib/meetings'
import { MockRoomProvider } from '../../live/MockRoomProvider'
import type { LiveEntryState, LiveParticipant } from '../../live/RoomProvider'
import { useLiveRoom } from '../../live/useLiveRoom'
import type { Meeting, RecordingStatusResponse, User } from '../../types'
import styles from './live.module.css'
import LoadError from '../LoadError'
import RecordingNotice from '../meetings/RecordingNotice'

/** 2_472_000 -> "00:41:12". */
function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000)
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

/** Milliseconds since a moment, updated every second, for the recording timer. */
function useElapsed(since: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return since ? Math.max(0, now - Date.parse(since)) : 0
}

function micIcon(p: LiveParticipant) {
  return p.muted || p.listener ? 'micOff' : 'mic'
}

function statusText(p: LiveParticipant, speaking: boolean, hostId: string) {
  const parts = []
  if (p.id === hostId) parts.push('Host')
  if (p.listener) parts.push('listening only')
  else if (speaking) parts.push('speaking')
  else if (p.muted) parts.push('muted')
  return parts.join(' · ')
}

/** Someone's camera in their tile. Sound plays on its own, so the video is muted. */
function CameraView({
  track,
  label,
  mirrored = false,
}: {
  track: MediaStreamTrack
  label: string
  mirrored?: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (video.current) video.current.srcObject = new MediaStream([track])
  }, [track])
  return (
    <video
      ref={video}
      className={mirrored ? `${styles.tileVideo} ${styles.mirrored}` : styles.tileVideo}
      aria-label={label}
      autoPlay
      muted
      playsInline
    />
  )
}

/** Shown after the meeting ends, for the host and for everyone else. */
function EndedView({
  meeting,
  status,
}: {
  meeting: Meeting
  status: RecordingStatusResponse | null
}) {
  // The server already knows at the end when nothing was recorded.
  const nothingRecorded = status?.status === 'FAILED'
  return (
    <div className={styles.message}>
      <h1>{nothingRecorded ? 'The meeting has ended' : 'Processing started'}</h1>
      <p>
        {status ? 'You ended the meeting for everyone.' : 'The host ended the meeting.'}{' '}
        {nothingRecorded
          ? 'There is no recording to transcribe.'
          : 'The recording is being transcribed and analyzed.'}
      </p>
      {status && <ProcessingStatus recordingId={status.recordingId} initial={status} canManage />}
      <div className={styles.messageActions}>
        <Link className={styles.primaryLink} to={`/meetings/${meeting.id}`}>
          Open the meeting record
        </Link>
        <Link to="/meetings">Back to meetings</Link>
      </div>
    </div>
  )
}

interface RoomProps {
  meeting: Meeting
  user: User
  entry: LiveEntryState
}

/** SC-16 The live room: tiles, people, recording indicator and controls. */
function Room({ meeting, user, entry }: RoomProps) {
  const isHost = meeting.organizer.id === user.id
  // SC-16 camera toggle: shows your camera in your tile and sends it to the
  // others. Video is never recorded (FR-MM-22).
  const [cameraOn, setCameraOn] = useState(false)
  const camera = useCamera(cameraOn)
  const listener = entry.joinToken.listener
  const fetchToken = useCallback(
    () => issueJoinToken(meeting.id, { noticeAcknowledged: true, listener }),
    [meeting.id, listener],
  )
  const room = useLiveRoom({
    room: {
      meetingId: meeting.id,
      // The organizer is usually also in the participant list: count them once.
      invited: [meeting.organizer, ...meeting.participants].filter(
        (p, i, all) => p.id !== user.id && all.findIndex((q) => q.id === p.id) === i,
      ),
    },
    user,
    firstToken: entry.joinToken,
    microphoneId: entry.microphoneId,
    fetchToken,
  })
  // Send the camera while in the room, and again after a rejoin.
  const cameraTrack = camera.stream?.getVideoTracks()[0] ?? null
  const { sendCamera, phase } = room
  useEffect(() => {
    if (phase === 'in-room') sendCamera(cameraTrack)
  }, [sendCamera, phase, cameraTrack])
  const elapsed = useElapsed(meeting.startedAt)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [ending, setEnding] = useState(false)
  const [endError, setEndError] = useState('')
  const [endStatus, setEndStatus] = useState<RecordingStatusResponse | null>(null)

  async function end() {
    setEnding(true)
    setEndError('')
    try {
      const status = await endMeeting(meeting.id)
      setEndStatus(status)
      setConfirmEnd(false)
      await room.closeAfterEnd()
    } catch (error) {
      setEndError(userMessage(error, 'Could not end the meeting. Try again.'))
    } finally {
      setEnding(false)
    }
  }

  // LiveKit closes the room a moment before the server answers the host.
  if (room.phase === 'ended' && ending) {
    return (
      <div className={styles.message}>
        <p role="status">Ending the meeting…</p>
      </div>
    )
  }
  if (room.phase === 'ended') return <EndedView meeting={meeting} status={endStatus} />

  if (room.phase === 'left' || room.phase === 'failed') {
    return (
      <div className={styles.message}>
        <h1>{room.phase === 'left' ? 'You left the meeting' : 'You are not connected'}</h1>
        <p>
          {room.phase === 'left'
            ? 'The meeting goes on without you. You can come back while it is live.'
            : `${room.error} Check your connection, then try again.`}
        </p>
        <div className={styles.messageActions}>
          <Button onClick={() => void room.rejoin()}>
            {room.phase === 'left' ? 'Rejoin' : 'Try again'}
          </Button>
          <Link to="/meetings">Back to meetings</Link>
        </div>
      </div>
    )
  }

  if (room.phase === 'joining') {
    return (
      <div className={styles.message}>
        <p role="status">Entering the room…</p>
      </div>
    )
  }

  const people = [...room.participants].sort(
    (a, b) => Number(b.id === meeting.organizer.id) - Number(a.id === meeting.organizer.id),
  )
  const local = room.local
  const canTalk = !!local && !local.listener

  return (
    <div className={styles.room}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title} dir="auto">
            {meeting.title}
          </h1>
          <p className={styles.subtle}>Hosted by {meeting.organizer.name}</p>
        </div>
        <div className={styles.headerRight}>
          {room.recording === 'recording' ? (
            <span className={styles.recording} role="status">
              <span className={styles.recDot} aria-hidden="true" />
              Recording · <span className={styles.mono}>{formatElapsed(elapsed)}</span>
            </span>
          ) : (
            <span className={styles.notRecording}>Not recording</span>
          )}
          <span className={styles.subtle}>{people.length} present</span>
        </div>
      </header>

      {room.phase === 'reconnecting' && (
        <div className={styles.banner} role="status">
          Connection lost. Reconnecting… (attempt {room.attempt} of {room.maxAttempts})
        </div>
      )}

      <div className={styles.body}>
        <ul className={styles.tiles} aria-label="Video tiles">
          {people.map((p) => {
            const speaking = room.activeSpeaker === p.id
            const video = p.isLocal ? cameraTrack : p.video
            return (
              <li
                key={p.id}
                className={speaking ? `${styles.tile} ${styles.speaking}` : styles.tile}
                aria-label={`${p.name}${p.isLocal ? ' (you)' : ''}${speaking ? ', speaking' : ''}`}
              >
                {video ? (
                  <CameraView
                    track={video}
                    label={p.isLocal ? 'Your camera' : `Camera of ${p.name}`}
                    mirrored={p.isLocal}
                  />
                ) : (
                  <Avatar name={p.name} size={72} />
                )}
                <span className={styles.nameChip}>
                  <Icon name={micIcon(p)} size={14} />
                  {p.name}
                  {p.isLocal && ' (you)'}
                </span>
              </li>
            )
          })}
        </ul>

        <aside className={styles.side}>
          <h2 className={styles.sideTitle}>Participants</h2>
          <ul className={styles.people} aria-label="Participants">
            {people.map((p) => {
              const speaking = room.activeSpeaker === p.id
              return (
                <li key={p.id} className={styles.person}>
                  <Avatar name={p.name} size={28} />
                  <span className={styles.personText}>
                    <span>
                      {p.name}
                      {p.isLocal && ' (you)'}
                    </span>
                    <span className={styles.subtle}>
                      {statusText(p, speaking, meeting.organizer.id)}
                    </span>
                  </span>
                  <span className={p.muted || p.listener ? styles.micOff : styles.micOn}>
                    <Icon name={micIcon(p)} size={15} />
                    <span className="visually-hidden">
                      {p.muted || p.listener ? 'microphone off' : 'microphone on'}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
          <p className={styles.note}>
            Audio only is recorded, one track per person. Video is not recorded.
          </p>
          {camera.error && <p className={styles.note}>{camera.error}</p>}
        </aside>
      </div>

      <footer className={styles.controls}>
        <button
          type="button"
          className={styles.roundButton}
          aria-pressed={canTalk ? !!local?.muted : undefined}
          disabled={!canTalk}
          onClick={() => local && room.mute(!local.muted)}
        >
          <Icon name={canTalk && !local?.muted ? 'mic' : 'micOff'} size={20} />
          <span className="visually-hidden">
            {canTalk ? 'Mute microphone' : 'Listening only, no microphone'}
          </span>
        </button>
        <button
          type="button"
          className={`${styles.roundButton} ${styles.cameraButton}`}
          aria-pressed={cameraOn}
          disabled={!canTalk}
          onClick={() => setCameraOn((on) => !on)}
        >
          <Icon name={cameraOn ? 'camera' : 'cameraOff'} size={20} />
          <span className="visually-hidden">
            {canTalk ? 'Camera' : 'Listening only, no camera'}
          </span>
        </button>
        <Button variant="secondary" onClick={() => void room.leave()}>
          Leave
        </Button>
        {isHost && (
          <Button variant="danger" onClick={() => setConfirmEnd(true)}>
            End meeting for everyone
          </Button>
        )}
        {import.meta.env.DEV && room.provider instanceof MockRoomProvider && (
          <button
            type="button"
            className={styles.devButton}
            onClick={() => (room.provider as MockRoomProvider).simulateDisconnect(1)}
          >
            Simulate connection loss
          </button>
        )}
      </footer>

      <ConfirmDialog
        open={confirmEnd}
        title="End the meeting for everyone?"
        confirmLabel="End meeting"
        cancelLabel="Keep meeting"
        danger
        busy={ending}
        onConfirm={() => void end()}
        onCancel={() => setConfirmEnd(false)}
      >
        <p>
          Everyone leaves the room and the recording stops. Transcription and analysis start right
          away. This cannot be undone.
        </p>
        {endError && <Notice tone="danger">{endError}</Notice>}
      </ConfirmDialog>
    </div>
  )
}

interface NoticeGateProps {
  meeting: Meeting
  onEnter: (entry: LiveEntryState) => void
}

/** The recording notice every participant must acknowledge before entering (BR-05). */
function NoticeGate({ meeting, onEnter }: NoticeGateProps) {
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState<'mic' | 'listener' | null>(null)
  const [error, setError] = useState('')

  async function enter(listener: boolean) {
    setBusy(listener ? 'listener' : 'mic')
    setError('')
    try {
      const joinToken = await issueJoinToken(meeting.id, {
        noticeAcknowledged: acknowledged,
        listener,
      })
      onEnter({ joinToken, microphoneId: '' })
    } catch (err) {
      setError(userMessage(err, 'Could not enter. Try again.'))
      setBusy(null)
    }
  }

  return (
    <div className={styles.message}>
      <p className={styles.eyebrow} dir="auto">
        {meeting.title}
      </p>
      <h1>Before you enter</h1>
      <RecordingNotice />
      <Checkbox
        label="I have read the recording notice"
        checked={acknowledged}
        onChange={(event) => setAcknowledged(event.target.checked)}
      />
      {error && <Notice tone="danger">{error}</Notice>}
      <div className={styles.messageActions}>
        <Button
          disabled={!acknowledged || busy !== null}
          loading={busy === 'mic'}
          onClick={() => void enter(false)}
        >
          Enter meeting
        </Button>
        <Button
          variant="ghost"
          disabled={!acknowledged || busy !== null}
          loading={busy === 'listener'}
          onClick={() => void enter(true)}
        >
          Enter without a microphone
        </Button>
      </div>
      <Link to={`/meetings/${meeting.id}/join`}>Check your microphone first</Link>
    </div>
  )
}

/** SC-16 Live meeting room (UC-23). */
export default function LiveRoomPage() {
  const { meetingId = '' } = useParams()
  const location = useLocation()
  const { user } = useCurrentUser()
  const loadMeeting = useCallback(() => getMeeting(meetingId), [meetingId])
  const meeting = useAsync(loadMeeting)
  // Set by the device check screen, or by the notice below when opened directly.
  const [entry, setEntry] = useState<LiveEntryState | null>(
    (location.state as LiveEntryState | null) ?? null,
  )

  if (!user) return null
  const m = meeting.data

  let body
  if (meeting.error) {
    body = (
      <div className={styles.message}>
        <LoadError
          error={meeting.error}
          fallback="Could not load the meeting. Try again in a moment."
        />
        <Link to="/meetings">Back to meetings</Link>
      </div>
    )
  } else if (!m) {
    body = (
      <div className={styles.message}>
        <p role="status">Loading…</p>
      </div>
    )
  } else if (!relationTo(m, user.id).isInvited) {
    body = (
      <div className={styles.message}>
        <Notice tone="danger">
          You are not invited to this meeting. Only invited people can join.
        </Notice>
        <Link to="/meetings">Back to meetings</Link>
      </div>
    )
  } else if (entry) {
    body = <Room meeting={m} user={user} entry={entry} />
  } else if (m.status === 'IN_PROGRESS') {
    body = <NoticeGate meeting={m} onEnter={setEntry} />
  } else {
    body = (
      <div className={styles.message}>
        <Notice tone="info">
          {m.status === 'SCHEDULED'
            ? 'This meeting has not started yet.'
            : m.status === 'ENDED'
              ? 'This meeting has ended.'
              : 'This meeting was cancelled.'}
        </Notice>
        <Link to={m.status === 'SCHEDULED' ? `/meetings/${m.id}/join` : `/meetings/${m.id}`}>
          {m.status === 'SCHEDULED' ? 'Go to the device check' : 'Open the meeting record'}
        </Link>
      </div>
    )
  }

  return <div className={styles.page}>{body}</div>
}
