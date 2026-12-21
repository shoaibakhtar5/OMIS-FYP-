import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiRequestError, userMessage } from '../api/errors'
import type { JoinToken } from '../types'
import { createRoomProvider, roomSettings, type RoomContext } from './index'
import type { LiveParticipant, RecordingState, RoomProvider } from './RoomProvider'

/**
 * - joining: entering the room for the first time or after Rejoin
 * - in-room: connected
 * - reconnecting: the connection dropped; retrying on its own
 * - failed: every retry failed; the user can try again
 * - left: the user left; the meeting goes on
 * - ended: the meeting is over for everyone
 */
export type RoomPhase = 'joining' | 'in-room' | 'reconnecting' | 'failed' | 'left' | 'ended'

/** The server says there is no meeting to go back to. */
function meetingIsOver(error: unknown) {
  return (
    error instanceof ApiRequestError &&
    (error.code === 'MEETING_ENDED' || error.code === 'MEETING_CANCELLED')
  )
}

interface UseLiveRoomOptions {
  room: RoomContext
  user: { id: string; name: string }
  /** Token for the first join, from the device check screen. */
  firstToken: JoinToken
  microphoneId: string
  /** Asks the server for a new token for the same user (rejoin). */
  fetchToken: () => Promise<JoinToken>
  retryDelaysMs?: number[]
}

/**
 * Runs one visit to the live room: joins, follows the provider's events,
 * and rejoins with the same identity after a dropped connection.
 */
export function useLiveRoom({
  room,
  user,
  firstToken,
  microphoneId,
  fetchToken,
  retryDelaysMs = roomSettings.retryDelaysMs,
}: UseLiveRoomOptions) {
  const [provider] = useState<RoomProvider>(() => createRoomProvider(room))
  const [phase, setPhase] = useState<RoomPhase>('joining')
  const [participants, setParticipants] = useState<LiveParticipant[]>([])
  const [activeSpeaker, setActiveSpeaker] = useState<string | null>(null)
  const [recording, setRecording] = useState<RecordingState>('stopped')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')

  // Read inside provider callbacks, which outlive a single render.
  const phaseRef = useRef<RoomPhase>('joining')
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const optionsRef = useRef({ user, microphoneId, fetchToken, retryDelaysMs })
  useEffect(() => {
    optionsRef.current = { user, microphoneId, fetchToken, retryDelaysMs }
  })

  const moveTo = useCallback((next: RoomPhase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  /** One join with the given token; resolves true when connected. */
  const joinWith = useCallback(
    async (token: JoinToken) => {
      const { user: u, microphoneId: mic } = optionsRef.current
      try {
        await provider.join({ token, userId: u.id, name: u.name, microphoneId: mic })
        return true
      } catch {
        return false
      }
    },
    [provider],
  )

  /** Rejoin after a drop, waiting longer after each failed try. */
  const reconnect = useCallback(async () => {
    const delays = optionsRef.current.retryDelaysMs
    for (let i = 0; i < delays.length; i++) {
      setAttempt(i + 1)
      await new Promise((resolve) => {
        retryTimer.current = setTimeout(resolve, delays[i])
      })
      // The user left, or the provider reconnected by itself.
      if (phaseRef.current !== 'reconnecting') return
      try {
        // A new token for the same user, so the room sees the same person.
        const token = await optionsRef.current.fetchToken()
        if (await joinWith(token)) {
          setAttempt(0)
          moveTo('in-room')
          return
        }
      } catch (err) {
        // The meeting may have ended while this browser was offline.
        if (meetingIsOver(err)) return moveTo('ended')
      }
    }
    setError('The connection could not be restored.')
    moveTo('failed')
  }, [joinWith, moveTo])

  // Follow the provider and join once on mount.
  useEffect(() => {
    const stops = [
      provider.onParticipants(setParticipants),
      provider.onActiveSpeaker(setActiveSpeaker),
      provider.onRecordingState(setRecording),
      provider.onConnectionState((state) => {
        if (state === 'ended') moveTo('ended')
        // A drop while in the room: rejoin on our own.
        if (state === 'disconnected' && phaseRef.current === 'in-room') {
          moveTo('reconnecting')
          void reconnect()
        }
        if (state === 'reconnecting' && phaseRef.current === 'in-room') moveTo('reconnecting')
        if (state === 'connected' && phaseRef.current === 'reconnecting') moveTo('in-room')
      }),
    ]
    let active = true
    void joinWith(firstToken).then((ok) => {
      if (!active) return
      if (ok) moveTo('in-room')
      else {
        setError('Could not enter the room.')
        moveTo('failed')
      }
    })
    return () => {
      active = false
      stops.forEach((stop) => stop())
      clearTimeout(retryTimer.current)
      phaseRef.current = 'left'
      void provider.leave()
    }
    // The first token is only used once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider])

  const leave = useCallback(async () => {
    clearTimeout(retryTimer.current)
    moveTo('left')
    await provider.leave()
  }, [provider, moveTo])

  /** Enter again after leaving or after the retries gave up. Same identity, new token. */
  const rejoin = useCallback(async () => {
    setError('')
    setAttempt(0)
    moveTo('joining')
    try {
      const token = await optionsRef.current.fetchToken()
      if (await joinWith(token)) return moveTo('in-room')
      setError('Could not enter the room.')
    } catch (err) {
      if (meetingIsOver(err)) return moveTo('ended')
      setError(userMessage(err, 'Could not enter the room.'))
    }
    moveTo('failed')
  }, [joinWith, moveTo])

  /** The host ended the meeting: leave the room quietly. */
  const closeAfterEnd = useCallback(async () => {
    clearTimeout(retryTimer.current)
    moveTo('ended')
    await provider.leave()
  }, [provider, moveTo])

  const local = participants.find((p) => p.isLocal) ?? null
  const mute = useCallback(
    (muted: boolean) => {
      void provider.mute(muted)
    },
    [provider],
  )

  const sendCamera = useCallback(
    (track: MediaStreamTrack | null) => {
      // The others keep seeing the avatar if the camera cannot be sent.
      provider.sendCamera(track).catch(() => undefined)
    },
    [provider],
  )

  return {
    provider,
    phase,
    participants,
    activeSpeaker,
    recording,
    attempt,
    maxAttempts: retryDelaysMs.length,
    error,
    local,
    mute,
    sendCamera,
    leave,
    rejoin,
    closeAfterEnd,
  }
}
