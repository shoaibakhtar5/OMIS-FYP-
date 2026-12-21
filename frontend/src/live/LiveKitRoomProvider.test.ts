import { describe, expect, it, vi } from 'vitest'
import type { JoinToken } from '../types'
import { LiveKitRoomProvider, type LiveKitModule } from './LiveKitRoomProvider'
import type { ConnectionState, LiveParticipant, RecordingState } from './RoomProvider'

/*
  A small stand-in for livekit-client: a room that records what the provider
  asks of it, and lets a test send the events LiveKit would send.
*/

type Handler = (...args: unknown[]) => void

class FakeParticipant {
  identity: string
  name: string
  isMicrophoneEnabled: boolean
  permissions: { canPublish: boolean }
  joinedAt = new Date('2026-12-21T10:00:00Z')
  setMicrophoneEnabled = vi.fn(async (on: boolean) => {
    this.isMicrophoneEnabled = on
  })

  constructor(identity: string, name: string, { canPublish = true, mic = false } = {}) {
    this.identity = identity
    this.name = name
    this.permissions = { canPublish }
    this.isMicrophoneEnabled = mic
  }
}

class FakeRoom {
  static last: FakeRoom
  /** The browser refuses the microphone. */
  static micRefused = false
  handlers = new Map<string, Handler[]>()
  localParticipant = new FakeParticipant('', '')
  remoteParticipants = new Map<string, FakeParticipant>()
  connect = vi.fn(async (_url: string, token: string) => {
    if (token === 'bad') throw new Error('could not connect')
    const local = JSON.parse(token) as { id: string; name: string; listener: boolean }
    this.localParticipant = new FakeParticipant(local.id, local.name, {
      canPublish: !local.listener,
    })
    if (FakeRoom.micRefused) {
      this.localParticipant.setMicrophoneEnabled.mockRejectedValue(new Error('denied'))
    }
  })
  disconnect = vi.fn(async () => undefined)
  startAudio = vi.fn(async () => undefined)
  options: unknown

  constructor(options: unknown) {
    this.options = options
    FakeRoom.last = this
  }

  on(event: string, handler: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler])
    return this
  }

  removeAllListeners() {
    this.handlers.clear()
    return this
  }

  emit(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.forEach((h) => h(...args))
  }
}

const fakeLiveKit = {
  Room: FakeRoom,
  RoomEvent: {
    ParticipantConnected: 'participantConnected',
    ParticipantDisconnected: 'participantDisconnected',
    ParticipantNameChanged: 'participantNameChanged',
    ParticipantPermissionsChanged: 'participantPermissionsChanged',
    TrackPublished: 'trackPublished',
    TrackUnpublished: 'trackUnpublished',
    TrackMuted: 'trackMuted',
    TrackUnmuted: 'trackUnmuted',
    LocalTrackPublished: 'localTrackPublished',
    LocalTrackUnpublished: 'localTrackUnpublished',
    TrackSubscribed: 'trackSubscribed',
    TrackUnsubscribed: 'trackUnsubscribed',
    ActiveSpeakersChanged: 'activeSpeakersChanged',
    ConnectionStateChanged: 'connectionStateChanged',
    Disconnected: 'disconnected',
  },
  DisconnectReason: { CLIENT_INITIATED: 1, DUPLICATE_IDENTITY: 2, ROOM_DELETED: 5 },
  ConnectionState: {
    Disconnected: 'disconnected',
    Connecting: 'connecting',
    Connected: 'connected',
    Reconnecting: 'reconnecting',
    SignalReconnecting: 'signalReconnecting',
  },
  Track: { Kind: { Audio: 'audio', Video: 'video' } },
} as unknown as LiveKitModule

/** The fake room reads who joins from the token text. */
function tokenFor(id: string, name: string, listener = false): JoinToken {
  return {
    token: JSON.stringify({ id, name, listener }),
    serverUrl: 'ws://localhost:7880',
    expiresAt: '2026-12-21T10:10:00Z',
    listener,
  }
}

async function joined(listener = false) {
  const provider = new LiveKitRoomProvider(async () => fakeLiveKit)
  const states: ConnectionState[] = []
  const recording: RecordingState[] = []
  let people: LiveParticipant[] = []
  provider.onConnectionState((s) => states.push(s))
  provider.onRecordingState((s) => recording.push(s))
  provider.onParticipants((p) => (people = p))
  await provider.join({
    token: tokenFor('u-pm', 'Bilal Ahmed', listener),
    userId: 'u-pm',
    name: 'Bilal Ahmed',
    microphoneId: 'mic-2',
  })
  return { provider, room: FakeRoom.last, states, recording, people: () => people }
}

describe('LiveKitRoomProvider', () => {
  it('joins with the token, sends the chosen microphone and shows the room as recording', async () => {
    const { room, states, recording, people } = await joined()

    expect(room.connect).toHaveBeenCalledWith('ws://localhost:7880', expect.any(String))
    expect(room.options).toEqual({ audioCaptureDefaults: { deviceId: 'mic-2' } })
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true)
    expect(states).toEqual(['connecting', 'connected'])
    expect(recording).toEqual(['recording'])
    expect(people()).toEqual([
      {
        id: 'u-pm',
        name: 'Bilal Ahmed',
        muted: false,
        listener: false,
        isLocal: true,
        joinedAt: '2026-12-21T10:00:00.000Z',
      },
    ])
  })

  it('never sends a listener’s microphone (UC-23 4.c)', async () => {
    const { provider, room, people } = await joined(true)

    expect(room.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled()
    expect(people()[0]).toMatchObject({ listener: true, muted: true })
    await provider.mute(false)
    expect(room.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled()
  })

  it('follows who is in the room, who is muted and who is speaking', async () => {
    const { provider, room, people } = await joined()
    const speakers: (string | null)[] = []
    provider.onActiveSpeaker((id) => speakers.push(id))

    const hamza = new FakeParticipant('u-emp', 'Hamza Raza', { mic: true })
    room.remoteParticipants.set('u-emp', hamza)
    room.emit('participantConnected', hamza)
    expect(people().map((p) => p.name)).toEqual(['Hamza Raza', 'Bilal Ahmed'])

    hamza.isMicrophoneEnabled = false
    room.emit('trackMuted')
    expect(people()[0].muted).toBe(true)

    room.emit('activeSpeakersChanged', [hamza])
    room.emit('activeSpeakersChanged', [])
    expect(speakers).toEqual(['u-emp', null])

    await provider.mute(true)
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(false)
    expect(people()[1].muted).toBe(true)
  })

  it('plays each remote voice in a hidden audio element and removes it again', async () => {
    const { room } = await joined()
    const element = document.createElement('audio')
    const track = { kind: 'audio', attach: vi.fn(() => element), detach: vi.fn(() => [element]) }

    room.emit('trackSubscribed', track)
    expect(element.hidden).toBe(true)
    expect(document.body.contains(element)).toBe(true)

    room.emit('trackUnsubscribed', track)
    expect(document.body.contains(element)).toBe(false)

    const video = { kind: 'video', attach: vi.fn(), detach: vi.fn(() => []) }
    room.emit('trackSubscribed', video)
    expect(video.attach).not.toHaveBeenCalled()
  })

  it('reports the end of the meeting when the host deletes the room', async () => {
    const { room, states, recording } = await joined()

    room.emit('disconnected', 5)

    expect(states.at(-1)).toBe('ended')
    expect(recording.at(-1)).toBe('stopped')
  })

  it('reports a dropped connection so the screen can rejoin, and LiveKit’s own retries', async () => {
    const { room, states } = await joined()

    room.emit('connectionStateChanged', 'reconnecting')
    room.emit('connectionStateChanged', 'connected')
    room.emit('disconnected', undefined)

    expect(states.slice(2)).toEqual(['reconnecting', 'connected', 'disconnected'])
  })

  it('stays in the room, muted, when the microphone cannot be opened', async () => {
    FakeRoom.micRefused = true
    try {
      const { provider, states, people } = await joined()

      expect(states.at(-1)).toBe('connected')
      expect(people()[0]).toMatchObject({ isLocal: true, muted: true })
      await expect(provider.mute(false)).resolves.toBeUndefined()
    } finally {
      FakeRoom.micRefused = false
    }
  })

  it('rejects and reports disconnected when the room cannot be reached', async () => {
    const provider = new LiveKitRoomProvider(async () => fakeLiveKit)
    const states: ConnectionState[] = []
    provider.onConnectionState((s) => states.push(s))

    await expect(
      provider.join({
        token: { ...tokenFor('u-pm', 'Bilal Ahmed'), token: 'bad' },
        userId: 'u-pm',
        name: 'Bilal Ahmed',
        microphoneId: '',
      }),
    ).rejects.toThrow('could not connect')
    expect(states).toEqual(['connecting', 'disconnected'])
  })

  it('leaves quietly: no "disconnected" that would start a rejoin', async () => {
    const { provider, room, states, people } = await joined()

    await provider.leave()
    room.emit('disconnected', 1)

    expect(room.disconnect).toHaveBeenCalled()
    expect(people()).toEqual([])
    expect(states).toEqual(['connecting', 'connected'])
  })
})
