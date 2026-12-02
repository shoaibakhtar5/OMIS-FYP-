import type {
  CreateUploadRequest,
  JoinTokenRequest,
  MeetingQuery,
  Paginated,
  ScheduleMeetingRequest,
  SpeakerMappingRequest,
  StartMeetingRequest,
  TranscriptSegment,
  UpdateMeetingRequest,
} from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'
import { malformedIdAsNotFound } from './errors'

/** Meetings the user may see, newest first, one page at a time. */
export function listMeetings(query: MeetingQuery = {}) {
  return callEndpoint(ENDPOINTS.listMeetings, { input: query })
}

/** Largest page EP-14 accepts (openapi.yaml PageSize, maximum 200). */
export const MEETING_PAGE_MAX = 200

/**
 * Every meeting matching the filters (use from/to to keep it small), read
 * page by page within the server's page-size limit.
 */
export async function listAllMeetings(query: Omit<MeetingQuery, 'page' | 'pageSize'> = {}) {
  const read = (page: number) => listMeetings({ ...query, page, pageSize: MEETING_PAGE_MAX })
  const first = await read(1)
  const items = [...first.items]
  for (let page = 2; items.length < first.total; page++) {
    const next = await read(page)
    if (next.items.length === 0) break
    items.push(...next.items)
  }
  return items
}

/**
 * EP-15. A malformed id (an old link, or a demo id such as "m-1" while the
 * meetings come from the real server) is answered 422 by the server; it is
 * shown like any unknown meeting, in plain words (UI-02).
 */
export async function getMeeting(id: string) {
  try {
    return await callEndpoint(ENDPOINTS.getMeeting, { params: { id } })
  } catch (error) {
    throw malformedIdAsNotFound(error, 'This meeting does not exist.')
  }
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

/** Passages per request when reading a transcript (EP-24 is paged). */
export const TRANSCRIPT_PAGE_SIZE = 200

/**
 * EP-24: the whole transcript of a meeting, read page by page so no single
 * request is large (UI-11). A 3-hour meeting has a few thousand passages.
 */
export async function getTranscript(
  id: string,
  pageSize = TRANSCRIPT_PAGE_SIZE,
): Promise<Paginated<TranscriptSegment>> {
  const read = (page: number) =>
    callEndpoint(ENDPOINTS.getTranscript, { params: { id }, input: { page, pageSize } })
  const first = await read(1)
  const items = [...first.items]
  for (let page = 2; items.length < first.total; page++) {
    const next = await read(page)
    if (next.items.length === 0) break
    items.push(...next.items)
  }
  return { items, total: first.total, page: 1, pageSize: items.length }
}

/** EP-25: the voices of an uploaded recording, for speaker mapping. */
export function listSpeakers(id: string) {
  return callEndpoint(ENDPOINTS.listSpeakers, { params: { id } })
}

/** EP-25: confirm which participant each voice is, or skip the mapping. */
export function saveSpeakerMapping(id: string, input: SpeakerMappingRequest) {
  return callEndpoint(ENDPOINTS.saveSpeakerMapping, { params: { id }, input })
}

/** EP-27: tasks of a meeting. Reviewers also get suggested and rejected ones. */
export function listMeetingTasks(id: string) {
  return callEndpoint(ENDPOINTS.listMeetingTasks, { params: { id } })
}

export function getAnalysis(id: string) {
  return callEndpoint(ENDPOINTS.getAnalysis, { params: { id } })
}

/** EP-20: where the recording is in processing. Polled while a status view is open. */
export function getRecordingStatus(recordingId: string) {
  return callEndpoint(ENDPOINTS.getRecordingStatus, { params: { id: recordingId } })
}

/** EP-23: a time-limited link to play a recording (NFR-SEC-08). */
export function getPlaybackUrl(recordingId: string) {
  return callEndpoint(ENDPOINTS.getPlaybackUrl, { params: { id: recordingId } })
}

/** EP-21: the organizer runs a failed recording again. */
export function retryRecording(recordingId: string) {
  return callEndpoint(ENDPOINTS.retryRecording, { params: { id: recordingId } })
}

/**
 * EP-17: upload the recording of a meeting held outside OMIS (UC-10). The
 * server creates the meeting record and the upload session in one step.
 */
export function createUpload(input: CreateUploadRequest) {
  return callEndpoint(ENDPOINTS.createUpload, { input })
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
