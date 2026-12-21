import type { JoinToken } from '../types'

/*
  The live room behind an interface, so the screen does not depend on one
  RTC library. LiveKitRoomProvider.ts joins the real LiveKit room; the mock
  provider (MockRoomProvider.ts) is used while the live endpoints are mocked
  and in tests. ./index.ts picks one.

  Rules the provider must keep (SRS):
  - One audio track per participant is recorded; video is never recorded.
  - The identity in the room is the signed-in user (from the join token),
    so a rejoin after a disconnect is the same person, not a new one.
*/

/** One person in the room as the provider sees them right now. */
export interface LiveParticipant {
  /** User id: the identity in the join token. */
  id: string
  name: string
  muted: boolean
  /** Entered without a microphone; nothing of theirs is recorded. */
  listener: boolean
  /** This browser's own user. */
  isLocal: boolean
  joinedAt: string
  /** Another person's camera while it is on. Your own preview comes from useCamera. */
  video?: MediaStreamTrack | null
}

/**
 * - connecting: join() is running
 * - connected: in the room
 * - reconnecting: the provider lost the connection and is trying itself
 * - disconnected: the connection is gone; the screen may rejoin
 * - ended: the host ended the meeting for everyone
 */
export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'ended'

export type RecordingState = 'recording' | 'stopped'

export interface JoinOptions {
  token: JoinToken
  /** The signed-in user; the room identity. */
  userId: string
  name: string
  /** Chosen on the device check screen; empty for the default microphone. */
  microphoneId: string
}

/** Stops a subscription. */
export type Unsubscribe = () => void

export interface RoomProvider {
  /** Enter the room. Rejects if the room cannot be reached. */
  join(options: JoinOptions): Promise<void>
  /** Leave the room. The meeting goes on for the others. */
  leave(): Promise<void>
  /** Turn the local microphone off or on. */
  mute(muted: boolean): Promise<void>
  /** Send this camera to the others, or stop with null. Video is never recorded. */
  sendCamera(track: MediaStreamTrack | null): Promise<void>
  /** Everyone in the room now, the local user included. */
  participants(): LiveParticipant[]
  /** User id of whoever is speaking now, or null. */
  activeSpeaker(): string | null

  onParticipants(listener: (participants: LiveParticipant[]) => void): Unsubscribe
  onActiveSpeaker(listener: (userId: string | null) => void): Unsubscribe
  onRecordingState(listener: (state: RecordingState) => void): Unsubscribe
  onConnectionState(listener: (state: ConnectionState) => void): Unsubscribe
}

/** What the device check screen hands to the room screen. */
export interface LiveEntryState {
  joinToken: JoinToken
  microphoneId: string
}
