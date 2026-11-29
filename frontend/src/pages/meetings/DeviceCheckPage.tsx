import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { getMeeting, getRoomState, issueJoinToken, startMeeting } from '../../api/meetings'
import Avatar from '../../components/Avatar/Avatar'
import AvatarStack from '../../components/AvatarStack/AvatarStack'
import Button from '../../components/Button/Button'
import Checkbox from '../../components/Checkbox/Checkbox'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useCamera, useMicrophone } from '../../hooks/useMediaCheck'
import { Icon } from '../../layouts/icons'
import { formatTime, relationTo } from '../../lib/meetings'
import type { JoinToken, Meeting, RoomState, User } from '../../types'
import styles from './deviceCheck.module.css'

const BARS = 12
const ROOM_REFRESH_MS = 5000

/** What the live meeting page (A-05) receives when the user enters. */
export interface LiveEntryState {
  joinToken: JoinToken
  microphoneId: string
}

/** Twelve bars that light up with the microphone level. */
function LevelMeter({ level }: { level: number }) {
  const lit = Math.round(level * BARS)
  return (
    <div
      className={styles.meter}
      role="meter"
      aria-label="Input level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
    >
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          className={i < lit ? styles.barOn : styles.bar}
          style={{ height: `${6 + ((i * 7) % 18)}px` }}
        />
      ))}
    </div>
  )
}

/** Keeps the "Who is here" panel and the meeting status up to date. */
function useRoom(meetingId: string) {
  const [room, setRoom] = useState<RoomState | null>(null)
  useEffect(() => {
    let active = true
    const load = () =>
      getRoomState(meetingId)
        .then((next) => {
          if (active) setRoom(next)
        })
        .catch(() => {
          // The meeting itself shows the error; the panel just stays empty.
        })
    void load()
    const timer = setInterval(load, ROOM_REFRESH_MS)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [meetingId])
  return room
}

interface DeviceCheckProps {
  meeting: Meeting
  user: User
}

function DeviceCheck({ meeting, user }: DeviceCheckProps) {
  const navigate = useNavigate()
  const [microphoneId, setMicrophoneId] = useState('')
  const [cameraOn, setCameraOn] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [entering, setEntering] = useState<'mic' | 'listener' | null>(null)
  const [enterError, setEnterError] = useState('')

  const mic = useMicrophone(microphoneId)
  const camera = useCamera(cameraOn)
  const room = useRoom(meeting.id)

  const { isOrganizer, isInvited } = relationTo(meeting, user.id)
  const status = room?.status ?? meeting.status
  const hostStarts = isOrganizer && status === 'SCHEDULED'
  const present = room?.participants ?? []
  const alreadyIn = present.some((p) => p.user.id === user.id)
  const full = !!room && !alreadyIn && present.length >= room.maxParticipants

  async function enter(listener: boolean) {
    setEnterError('')
    setEntering(listener ? 'listener' : 'mic')
    try {
      const joinToken = hostStarts
        ? await startMeeting(meeting.id, { noticeAcknowledged: acknowledged })
        : await issueJoinToken(meeting.id, { noticeAcknowledged: acknowledged, listener })
      const state: LiveEntryState = { joinToken, microphoneId: listener ? '' : microphoneId }
      navigate(`/meetings/${meeting.id}/live`, { state })
    } catch (error) {
      setEnterError(
        error instanceof ApiRequestError
          ? error.message
          : 'Could not enter the meeting. Try again.',
      )
      setEntering(null)
    }
  }

  let blocked = ''
  if (!isInvited) blocked = 'You are not invited to this meeting. Only invited people can join.'
  else if (status === 'ENDED') blocked = 'This meeting has ended.'
  else if (status === 'CANCELLED') blocked = 'This meeting was cancelled.'

  const micReady = !!mic.stream && !mic.error
  const waitingForHost = !isOrganizer && status === 'SCHEDULED'
  const canEnter = acknowledged && !waitingForHost && !full && entering === null
  // "default" and "communications" are Chrome's aliases of real devices.
  const microphones = [
    { value: '', label: 'Default microphone' },
    ...mic.devices
      .filter((device) => device.deviceId !== 'default' && device.deviceId !== 'communications')
      .map((device, i) => ({
        value: device.deviceId,
        label: device.label || `Microphone ${i + 1}`,
      })),
  ]

  return (
    <div className={styles.layout}>
      <section aria-label="Your devices" className={styles.devices}>
        <div className={styles.stage}>
          {camera.stream?.active ? (
            <video
              className={styles.video}
              aria-label="Camera preview"
              autoPlay
              muted
              playsInline
              ref={(video) => {
                if (video && video.srcObject !== camera.stream) video.srcObject = camera.stream
              }}
            />
          ) : (
            <div className={styles.cameraOff}>
              <Avatar name={user.name} size={84} />
              <p>Camera is off</p>
            </div>
          )}
          <div className={styles.stageButtons}>
            <span
              className={styles.stageIcon}
              title={micReady ? 'Microphone is on' : 'Microphone is not working'}
            >
              <Icon name={micReady ? 'mic' : 'micOff'} />
              <span className="visually-hidden">
                {micReady ? 'Microphone is on' : 'Microphone is not working'}
              </span>
            </span>
            <button
              type="button"
              className={styles.stageIcon}
              aria-pressed={cameraOn}
              onClick={() => setCameraOn((on) => !on)}
            >
              <Icon name={cameraOn ? 'camera' : 'cameraOff'} />
              <span className="visually-hidden">Camera preview</span>
            </button>
          </div>
        </div>
        <p className={styles.hint}>The camera is only a preview for you. Video is not recorded.</p>
        {camera.error && <Notice tone="warning">{camera.error}</Notice>}

        <div className={styles.micRow}>
          <Select
            label="Microphone"
            options={microphones}
            value={microphoneId}
            onChange={(event) => setMicrophoneId(event.target.value)}
            disabled={microphones.length < 2}
          />
          <div className={styles.levelField}>
            <span className={styles.levelLabel}>Input level</span>
            <div className={styles.levelBox}>
              <LevelMeter level={mic.level} />
              <span className={styles.hint}>Speak to test</span>
            </div>
          </div>
        </div>

        {mic.error && (
          <Notice tone="danger">
            {mic.error}{' '}
            <button type="button" className={styles.inlineButton} onClick={mic.retry}>
              Try again
            </button>
          </Notice>
        )}
      </section>

      <section aria-label="Join the meeting" className={styles.joinCard}>
        <h2 className={styles.cardTitle}>Who is here</h2>
        <div className={styles.presence}>
          {present.length > 0 && <AvatarStack names={present.map((p) => p.user.name)} size={32} />}
          <span className={styles.hint}>
            {status === 'IN_PROGRESS'
              ? `${present.length} ${present.length === 1 ? 'person' : 'people'} present` +
                (room?.startedAt ? ` · started ${formatTime(room.startedAt)}` : '')
              : 'No one is here yet'}
          </span>
        </div>

        {blocked ? (
          <>
            <Notice tone="info">{blocked}</Notice>
            <Link className={styles.backLink} to="/meetings">
              Back to meetings
            </Link>
          </>
        ) : (
          <>
            <Notice tone="warning">
              <strong>This meeting is recorded.</strong> Your audio is recorded on a track of its
              own and transcribed after the meeting. Video is not recorded.
            </Notice>
            <Checkbox
              label="I have read the recording notice"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />

            {waitingForHost && (
              <Notice tone="info">
                The host has not started this meeting yet. This page updates when they do.
              </Notice>
            )}
            {full && (
              <Notice tone="warning">This meeting is full ({room?.maxParticipants} people).</Notice>
            )}
            {enterError && <Notice tone="danger">{enterError}</Notice>}
            {!micReady && acknowledged && !waitingForHost && (
              <p className={styles.hint}>
                {hostStarts
                  ? 'Your microphone is not working. Fix it to start the meeting.'
                  : 'Your microphone is not working. You can still enter and listen.'}
              </p>
            )}

            <Button
              className={styles.fullWidth}
              disabled={!canEnter || !micReady}
              loading={entering === 'mic'}
              onClick={() => void enter(false)}
            >
              {hostStarts ? 'Start meeting' : 'Enter meeting'}
            </Button>
            {!hostStarts && (
              <Button
                variant="ghost"
                className={styles.fullWidth}
                disabled={!canEnter}
                loading={entering === 'listener'}
                onClick={() => void enter(true)}
              >
                Enter without a microphone
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  )
}

/** SC-15 Device check and join (UC-22, UC-23). */
export default function DeviceCheckPage() {
  const { meetingId = '' } = useParams()
  const { user } = useCurrentUser()
  const loadMeeting = useCallback(() => getMeeting(meetingId), [meetingId])
  const meeting = useAsync(loadMeeting)

  if (!user) return null

  return (
    <div className={styles.page}>
      <PageHeader eyebrow={meeting.data?.title ?? 'Meetings'} title="Check your devices" />
      {meeting.error ? (
        <Notice tone="danger">
          {meeting.error instanceof ApiRequestError
            ? meeting.error.message
            : 'Could not load the meeting. Try again in a moment.'}
        </Notice>
      ) : !meeting.data ? (
        <p className={styles.hint} role="status">
          Loading…
        </p>
      ) : (
        <DeviceCheck meeting={meeting.data} user={user} />
      )}
    </div>
  )
}
