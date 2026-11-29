import type { PageQuery } from '../types'
import { callEndpoint } from './client'
import { ENDPOINTS } from './endpoints'

/** Meetings in the signed-in user's organization, one page at a time. */
export function listMeetings(query: PageQuery = {}) {
  return callEndpoint(ENDPOINTS.listMeetings, { input: query })
}

export function getMeeting(id: string) {
  return callEndpoint(ENDPOINTS.getMeeting, { params: { id } })
}

export function getTranscript(id: string) {
  return callEndpoint(ENDPOINTS.getTranscript, { params: { id } })
}

export function getAnalysis(id: string) {
  return callEndpoint(ENDPOINTS.getAnalysis, { params: { id } })
}
