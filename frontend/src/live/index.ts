import { MockRoomProvider } from './MockRoomProvider'
import type { RoomProvider } from './RoomProvider'

export type * from './RoomProvider'

/** Waits between automatic rejoin attempts after a drop. Tests shorten them. */
export const roomSettings = { retryDelaysMs: [1000, 2000, 4000, 8000, 8000] }

/** What the room screen knows when it makes a provider. */
export interface RoomContext {
  meetingId: string
  /** The invited people other than the local user (the mock seats some of them). */
  invited: { id: string; name: string }[]
}

/** Makes the provider for one visit to the room screen. */
export type RoomProviderFactory = (room: RoomContext) => RoomProvider

/** The mock seats three invited people, filling up with demo names when fewer were invited. */
const mockFactory: RoomProviderFactory = ({ invited }) => {
  const demo = [
    { id: 'demo-1', name: 'Sana Malik' },
    { id: 'demo-2', name: 'Omar Farooq' },
    { id: 'demo-3', name: 'Ayesha Khan' },
  ]
  const people = [...invited, ...demo].slice(0, 3).map((p, i) => ({ ...p, muted: i === 1 }))
  return new MockRoomProvider({ people })
}

let factory: RoomProviderFactory = mockFactory

/**
 * Swap the room provider, e.g. a LiveKit one once the backend is ready:
 *   setRoomProviderFactory(() => new LiveKitRoomProvider())
 * Tests use it to get hold of the mock.
 */
export function setRoomProviderFactory(next: RoomProviderFactory | null) {
  factory = next ?? mockFactory
}

export function createRoomProvider(room: RoomContext): RoomProvider {
  return factory(room)
}
