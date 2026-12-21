import type {
  ConnectionState,
  JoinOptions,
  LiveParticipant,
  RecordingState,
  RoomProvider,
  Unsubscribe,
} from './RoomProvider'

export interface MockRoomOptions {
  /** Other people already in the room. Defaults to three demo people. */
  people?: { id: string; name: string; muted?: boolean }[]
  /** How often the active speaker changes, in milliseconds. */
  speakerEveryMs?: number
  /** How long join() takes, in milliseconds. */
  joinDelayMs?: number
}

const DEMO_PEOPLE = [
  { id: 'demo-1', name: 'Sana Malik' },
  { id: 'demo-2', name: 'Omar Farooq', muted: true },
  { id: 'demo-3', name: 'Ayesha Khan' },
]

/**
 * A pretend room for development and tests. It simulates the local user
 * plus three others (four people in all) and moves the active speaker
 * between the unmuted people every few seconds. Test helpers at the
 * bottom drop the connection or end the room.
 */
export class MockRoomProvider implements RoomProvider {
  private people: LiveParticipant[] = []
  private speaker: string | null = null
  private timer: ReturnType<typeof setInterval> | undefined
  private connection: ConnectionState = 'disconnected'
  private failNextJoins = 0
  private readonly others: { id: string; name: string; muted?: boolean }[]
  private readonly speakerEveryMs: number
  private readonly joinDelayMs: number

  private participantListeners = new Set<(p: LiveParticipant[]) => void>()
  private speakerListeners = new Set<(id: string | null) => void>()
  private recordingListeners = new Set<(s: RecordingState) => void>()
  private connectionListeners = new Set<(s: ConnectionState) => void>()

  constructor(options: MockRoomOptions = {}) {
    this.others = options.people ?? DEMO_PEOPLE
    this.speakerEveryMs = options.speakerEveryMs ?? 3000
    this.joinDelayMs = options.joinDelayMs ?? 300
  }

  async join({ token, userId, name }: JoinOptions): Promise<void> {
    this.setConnection('connecting')
    await new Promise((resolve) => setTimeout(resolve, this.joinDelayMs))
    if (this.failNextJoins > 0) {
      this.failNextJoins -= 1
      this.setConnection('disconnected')
      throw new Error('The room server cannot be reached.')
    }
    const now = new Date().toISOString()
    // The same user id always means the same person, so a rejoin replaces
    // the old entry instead of adding a second one.
    this.people = [
      ...this.others
        .filter((p) => p.id !== userId)
        .map((p) => ({
          id: p.id,
          name: p.name,
          muted: !!p.muted,
          listener: false,
          isLocal: false,
          joinedAt: now,
        })),
      {
        id: userId,
        name,
        muted: token.listener,
        listener: token.listener,
        isLocal: true,
        joinedAt: now,
      },
    ]
    this.setConnection('connected')
    this.emitParticipants()
    this.recordingListeners.forEach((l) => l('recording'))
    this.startSpeakerTimer()
  }

  async leave(): Promise<void> {
    this.stopSpeakerTimer()
    this.people = this.people.filter((p) => !p.isLocal)
    this.setSpeaker(null)
    this.emitParticipants()
    this.setConnection('disconnected')
  }

  async mute(muted: boolean): Promise<void> {
    this.people = this.people.map((p) => (p.isLocal && !p.listener ? { ...p, muted } : p))
    if (muted && this.speaker === this.localId()) this.setSpeaker(null)
    this.emitParticipants()
  }

  /** Nobody else is really in the pretend room, so there is nobody to send it to. */
  async sendCamera(): Promise<void> {}

  participants(): LiveParticipant[] {
    return this.people
  }

  activeSpeaker(): string | null {
    return this.speaker
  }

  onParticipants(listener: (p: LiveParticipant[]) => void): Unsubscribe {
    return this.add(this.participantListeners, listener)
  }

  onActiveSpeaker(listener: (id: string | null) => void): Unsubscribe {
    return this.add(this.speakerListeners, listener)
  }

  onRecordingState(listener: (s: RecordingState) => void): Unsubscribe {
    return this.add(this.recordingListeners, listener)
  }

  onConnectionState(listener: (s: ConnectionState) => void): Unsubscribe {
    return this.add(this.connectionListeners, listener)
  }

  // ---- Simulation helpers (development and tests only)

  /** The network drops; the next `failJoins` join() calls fail too. */
  simulateDisconnect(failJoins = 0) {
    this.failNextJoins = failJoins
    this.stopSpeakerTimer()
    this.setSpeaker(null)
    this.setConnection('disconnected')
  }

  /** Someone else turns their camera on, or off with null. */
  simulateCamera(userId: string, video: MediaStreamTrack | null) {
    this.people = this.people.map((p) => (p.id === userId ? { ...p, video } : p))
    this.emitParticipants()
  }

  /** The host ended the meeting from another browser. */
  simulateRoomEnded() {
    this.stopSpeakerTimer()
    this.setSpeaker(null)
    this.recordingListeners.forEach((l) => l('stopped'))
    this.setConnection('ended')
  }

  // ---- Internals

  private localId() {
    return this.people.find((p) => p.isLocal)?.id ?? null
  }

  private startSpeakerTimer() {
    this.stopSpeakerTimer()
    this.nextSpeaker()
    this.timer = setInterval(() => this.nextSpeaker(), this.speakerEveryMs)
  }

  private stopSpeakerTimer() {
    clearInterval(this.timer)
    this.timer = undefined
  }

  /** The next unmuted person in turn becomes the active speaker. */
  private nextSpeaker() {
    const talkers = this.people.filter((p) => !p.muted && !p.isLocal)
    if (talkers.length === 0) return this.setSpeaker(null)
    const at = talkers.findIndex((p) => p.id === this.speaker)
    this.setSpeaker(talkers[(at + 1) % talkers.length].id)
  }

  private setSpeaker(id: string | null) {
    if (id === this.speaker) return
    this.speaker = id
    this.speakerListeners.forEach((l) => l(id))
  }

  private setConnection(state: ConnectionState) {
    this.connection = state
    this.connectionListeners.forEach((l) => l(state))
  }

  private emitParticipants() {
    const snapshot = [...this.people]
    this.participantListeners.forEach((l) => l(snapshot))
  }

  private add<T>(set: Set<T>, listener: T): Unsubscribe {
    set.add(listener)
    return () => set.delete(listener)
  }

  /** For tests: the current connection state. */
  get state(): ConnectionState {
    return this.connection
  }
}
