import type { Participant, RemoteTrack, Room } from 'livekit-client'
import type {
  ConnectionState,
  JoinOptions,
  LiveParticipant,
  RecordingState,
  RoomProvider,
  Unsubscribe,
} from './RoomProvider'

/** The parts of livekit-client this provider uses. Tests pass a fake. */
export type LiveKitModule = Pick<
  typeof import('livekit-client'),
  'Room' | 'RoomEvent' | 'DisconnectReason' | 'ConnectionState' | 'Track'
>

/** Loaded only when someone enters a real room, so the package stays out of the main bundle. */
const loadLiveKit = (): Promise<LiveKitModule> => import('livekit-client')

/**
 * The live room on the LiveKit server (docs/live-meetings.md). The browser talks
 * to LiveKit directly; our API only hands out the join token (EP-38, EP-39).
 *
 * - The identity in the token is the user id, so a rejoin is the same person.
 * - A listener's token may not publish: their microphone is never sent, so
 *   nothing of theirs is recorded (UC-23 4.c).
 * - Everyone hears everyone: each remote audio track plays in a hidden <audio>.
 * - The server records every microphone while the meeting runs (Egress), so the
 *   room shows "recording" while connected. Video is never sent or recorded.
 * - When the host ends the meeting, the API deletes the room and LiveKit
 *   disconnects everyone with ROOM_DELETED: that is "ended".
 */
export class LiveKitRoomProvider implements RoomProvider {
  private room: Room | null = null
  private lk: LiveKitModule | null = null
  private people: LiveParticipant[] = []
  private speaker: string | null = null
  private readonly audio = new Map<RemoteTrack, HTMLMediaElement[]>()

  private participantListeners = new Set<(p: LiveParticipant[]) => void>()
  private speakerListeners = new Set<(id: string | null) => void>()
  private recordingListeners = new Set<(s: RecordingState) => void>()
  private connectionListeners = new Set<(s: ConnectionState) => void>()

  private readonly load: () => Promise<LiveKitModule>

  constructor(load: () => Promise<LiveKitModule> = loadLiveKit) {
    this.load = load
  }

  async join({ token, microphoneId }: JoinOptions): Promise<void> {
    this.setConnection('connecting')
    // A rejoin after a drop starts with a fresh room object.
    this.closeRoom()
    try {
      const lk = (this.lk ??= await this.load())
      const room = new lk.Room({
        audioCaptureDefaults: microphoneId ? { deviceId: microphoneId } : {},
      })
      this.room = room
      this.follow(lk, room)
      await room.connect(token.serverUrl, token.token)
      // A microphone that cannot be opened leaves the person in the room, muted;
      // they can press Unmute to try again.
      if (!token.listener) await this.microphone(room, true)
      // The click on Join or Start counts as permission to play sound.
      await room.startAudio().catch(() => undefined)
    } catch (error) {
      this.closeRoom()
      this.setConnection('disconnected')
      throw error
    }
    this.setConnection('connected')
    this.recordingListeners.forEach((l) => l('recording'))
    this.emitParticipants()
  }

  async leave(): Promise<void> {
    const room = this.room
    this.closeRoom()
    this.people = []
    this.setSpeaker(null)
    this.emitParticipants()
    await room?.disconnect()
  }

  async mute(muted: boolean): Promise<void> {
    const room = this.room
    if (!room || !room.localParticipant.permissions?.canPublish) return
    await this.microphone(room, !muted)
    this.emitParticipants()
  }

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

  // ---- Internals

  /** Turns the room's events into the RoomProvider events the screen listens to. */
  private follow(lk: LiveKitModule, room: Room) {
    const E = lk.RoomEvent
    const refresh = () => this.room === room && this.emitParticipants()
    for (const event of [
      E.ParticipantConnected,
      E.ParticipantDisconnected,
      E.ParticipantNameChanged,
      E.ParticipantPermissionsChanged,
      E.TrackPublished,
      E.TrackUnpublished,
      E.TrackMuted,
      E.TrackUnmuted,
      E.LocalTrackPublished,
      E.LocalTrackUnpublished,
    ]) {
      room.on(event, refresh)
    }

    room.on(E.TrackSubscribed, (track) => {
      if (track.kind !== lk.Track.Kind.Audio) return
      const element = track.attach()
      element.hidden = true
      document.body.appendChild(element)
      this.audio.set(track, [element])
    })
    room.on(E.TrackUnsubscribed, (track) => this.detach(track))

    room.on(E.ActiveSpeakersChanged, (speakers: Participant[]) => {
      if (this.room === room) this.setSpeaker(speakers[0]?.identity ?? null)
    })

    room.on(E.ConnectionStateChanged, (state) => {
      if (this.room !== room) return
      // LiveKit retries on its own first; the screen shows "Reconnecting".
      if (
        state === lk.ConnectionState.Reconnecting ||
        state === lk.ConnectionState.SignalReconnecting
      ) {
        this.setConnection('reconnecting')
      } else if (state === lk.ConnectionState.Connected) {
        this.setConnection('connected')
      }
    })

    room.on(E.Disconnected, (reason) => {
      // leave() already let go of this room: nothing to report.
      if (this.room !== room) return
      this.closeRoom()
      this.people = []
      this.setSpeaker(null)
      this.emitParticipants()
      if (reason === lk.DisconnectReason.ROOM_DELETED) {
        this.recordingListeners.forEach((l) => l('stopped'))
        this.setConnection('ended')
      } else {
        // The screen asks for a new token and joins again (useLiveRoom).
        this.setConnection('disconnected')
      }
    })
  }

  /** Turn the microphone on or off; false when the browser refused it. */
  private async microphone(room: Room, on: boolean): Promise<boolean> {
    try {
      await room.localParticipant.setMicrophoneEnabled(on)
      return true
    } catch {
      return false
    }
  }

  /** Everyone in the room now, the local user last, as the mock does. */
  private snapshot(): LiveParticipant[] {
    const room = this.room
    if (!room) return []
    const view = (p: Participant, isLocal: boolean): LiveParticipant => {
      const listener = p.permissions ? !p.permissions.canPublish : false
      return {
        id: p.identity,
        name: p.name || p.identity,
        muted: listener || !p.isMicrophoneEnabled,
        listener,
        isLocal,
        joinedAt: (p.joinedAt ?? new Date()).toISOString(),
      }
    }
    return [
      ...[...room.remoteParticipants.values()].map((p) => view(p, false)),
      view(room.localParticipant, true),
    ]
  }

  private emitParticipants() {
    this.people = this.snapshot()
    const copy = [...this.people]
    this.participantListeners.forEach((l) => l(copy))
  }

  private setSpeaker(id: string | null) {
    if (id === this.speaker) return
    this.speaker = id
    this.speakerListeners.forEach((l) => l(id))
  }

  private setConnection(state: ConnectionState) {
    this.connectionListeners.forEach((l) => l(state))
  }

  private detach(track: RemoteTrack) {
    track.detach().forEach((element) => element.remove())
    this.audio.get(track)?.forEach((element) => element.remove())
    this.audio.delete(track)
  }

  /** Stop following the current room and remove its audio elements. */
  private closeRoom() {
    this.room?.removeAllListeners()
    this.room = null
    for (const track of [...this.audio.keys()]) this.detach(track)
  }

  private add<T>(set: Set<T>, listener: T): Unsubscribe {
    set.add(listener)
    return () => set.delete(listener)
  }
}
