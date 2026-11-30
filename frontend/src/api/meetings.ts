import type {
  CreateUploadSessionRequest,
  JoinTokenRequest,
  MeetingQuery,
  ScheduleMeetingRequest,
  StartMeetingRequest,
  UpdateMeetingRequest,
} from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** Meetings the user may see, newest first, one page at a time. */
export function listMeetings(query: MeetingQuery = {}) {
  return callEndpoint(ENDPOINTS.listMeetings, { input: query })
}

export function getMeeting(id: string) {
  return callEndpoint(ENDPOINTS.getMeeting, { params: { id } })
}

/** UC-07: the caller becomes the organizer; the server creates the room and join link. */
export function scheduleMeeting(input: ScheduleMeetingRequest) {
  return callEndpoint(ENDPOINTS.scheduleMeeting, { input })
}

/** UC-08: edit a meeting you organize. */
export function updateMeeting(id: string, changes: UpdateMeetingRequest) {
  return callEndpoint(ENDPOINTS.updateMeeting, { params: { id }, input: changes })
}

/** UC-08: cancel a scheduled meeting you organize. */
export function cancelMeeting(id: string) {
  return callEndpoint(ENDPOINTS.cancelMeeting, { params: { id } })
}

export function getTranscript(id: string) {
  return callEndpoint(ENDPOINTS.getTranscript, { params: { id } })
}

export function getAnalysis(id: string) {
  return callEndpoint(ENDPOINTS.getAnalysis, { params: { id } })
}

/** EP-20: where the recording is in processing. Polled while a status view is open. */
export function getRecordingStatus(recordingId: string) {
  return callEndpoint(ENDPOINTS.getRecordingStatus, { params: { id: recordingId } })
}

/** EP-21: the organizer runs a failed recording again. */
export function retryRecording(recordingId: string) {
  return callEndpoint(ENDPOINTS.retryRecording, { params: { id: recordingId } })
}

/** EP-17: start uploading a recording for a meeting held elsewhere (UC-10). */
export function createUploadSession(meetingId: string, input: CreateUploadSessionRequest) {
  return callEndpoint(ENDPOINTS.createUploadSession, { params: { id: meetingId }, input })
}

/** EP-18: send one part of the file. Parts are numbered from 0. */
export function uploadChunk(recordingId: string, index: number, chunk: Blob) {
  return callEndpoint(ENDPOINTS.uploadChunk, {
    params: { id: recordingId, n: String(index) },
    input: chunk,
  })
}

/** EP-19: every part is sent; processing starts. */
export function completeUpload(recordingId: string) {
  return callEndpoint(ENDPOINTS.completeUpload, { params: { id: recordingId } })
}

/** EP-38: the organizer starts the meeting and gets a join token. */
export function startMeeting(meetingId: string, input: StartMeetingRequest) {
  return callEndpoint(ENDPOINTS.startMeeting, { params: { id: meetingId }, input })
}

/** EP-39: an invited participant asks to enter a live meeting. */
export function issueJoinToken(meetingId: string, input: JoinTokenRequest) {
  return callEndpoint(ENDPOINTS.issueJoinToken, { params: { id: meetingId }, input })
}

/** EP-41: who is in the room now. */
export function getRoomState(meetingId: string) {
  return callEndpoint(ENDPOINTS.getRoomState, { params: { id: meetingId } })
}

/** EP-40: the host ends the meeting for everyone; processing starts. */
export function endMeeting(meetingId: string) {
  return callEndpoint(ENDPOINTS.endMeeting, { params: { id: meetingId } })
}
