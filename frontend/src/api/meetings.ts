import type { MeetingQuery, ScheduleMeetingRequest, UpdateMeetingRequest } from '../types'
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
