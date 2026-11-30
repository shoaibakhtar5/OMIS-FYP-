import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockRoomProvider } from './MockRoomProvider'
import type { ConnectionState } from './RoomProvider'

const TOKEN = {
  token: 't',
  serverUrl: 'wss://rtc.omis.test',
  expiresAt: '2026-12-01T00:00:00Z',
  listener: false,
}

const PEOPLE = [
  { id: 'u-pm', name: 'Bilal Ahmed' },
  { id: 'u-hr', name: 'Fatima Noor', muted: true },
  { id: 'u-ceo', name: 'Ayesha Khan' },
]

async function joined(provider: MockRoomProvider) {
  const done = provider.join({
    token: TOKEN,
    userId: 'u-emp',
    name: 'Hamza Raza',
    microphoneId: '',
  })
  await vi.advanceTimersByTimeAsync(10)
  await done
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('MockRoomProvider', () => {
  it('seats four people and marks the local user', async () => {
    const provider = new MockRoomProvider({ people: PEOPLE, joinDelayMs: 1 })
    await joined(provider)
    const people = provider.participants()
    expect(people).toHaveLength(4)
    expect(people.filter((p) => p.isLocal).map((p) => p.id)).toEqual(['u-emp'])
  })

  it('moves the active speaker between unmuted people', async () => {
    const provider = new MockRoomProvider({ people: PEOPLE, joinDelayMs: 1, speakerEveryMs: 100 })
    const speakers: (string | null)[] = []
    provider.onActiveSpeaker((id) => speakers.push(id))
    await joined(provider)
    await vi.advanceTimersByTimeAsync(250)
    expect(speakers.slice(0, 3)).toEqual(['u-pm', 'u-ceo', 'u-pm'])
    expect(speakers).not.toContain('u-hr')
  })

  it('reports recording and connection states', async () => {
    const provider = new MockRoomProvider({ people: PEOPLE, joinDelayMs: 1 })
    const states: ConnectionState[] = []
    const recording: string[] = []
    provider.onConnectionState((s) => states.push(s))
    provider.onRecordingState((s) => recording.push(s))
    await joined(provider)
    provider.simulateRoomEnded()
    expect(states).toEqual(['connecting', 'connected', 'ended'])
    expect(recording).toEqual(['recording', 'stopped'])
  })

  it('keeps the same identity after a drop and a rejoin', async () => {
    const provider = new MockRoomProvider({ people: PEOPLE, joinDelayMs: 1 })
    await joined(provider)
    provider.simulateDisconnect(1)
    await expect(
      Promise.all([
        provider.join({ token: TOKEN, userId: 'u-emp', name: 'Hamza Raza', microphoneId: '' }),
        vi.advanceTimersByTimeAsync(10),
      ]),
    ).rejects.toThrow('cannot be reached')
    await joined(provider)
    expect(provider.participants().filter((p) => p.id === 'u-emp')).toHaveLength(1)
    expect(provider.state).toBe('connected')
  })

  it('mutes the local user and leaves the room', async () => {
    const provider = new MockRoomProvider({ people: PEOPLE, joinDelayMs: 1 })
    await joined(provider)
    await provider.mute(true)
    expect(provider.participants().find((p) => p.isLocal)?.muted).toBe(true)
    await provider.leave()
    expect(provider.participants().some((p) => p.isLocal)).toBe(false)
    expect(provider.state).toBe('disconnected')
  })
})
