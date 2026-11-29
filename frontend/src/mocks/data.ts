import type { Meeting, Task } from '../types'
import { MOCK_ORG_ID } from './users'

/** A second organization, used to check that data from other orgs never shows up. */
export const OTHER_ORG_ID = 'org-other'

export const MOCK_MEETINGS: Meeting[] = [
  {
    id: 'm-1',
    orgId: MOCK_ORG_ID,
    title: 'Sprint planning',
    agenda: 'Plan the next sprint.',
    scheduledStart: '2026-11-24T10:00:00+05:00',
    scheduledEnd: '2026-11-24T11:00:00+05:00',
    organizerId: 'u-pm',
    source: 'LIVE',
    status: 'COMPLETED',
    joinLink: '/meetings/m-1/join',
    participantIds: ['u-pm', 'u-emp', 'u-ceo'],
    createdAt: '2026-11-20T09:00:00+05:00',
  },
  {
    id: 'm-2',
    orgId: MOCK_ORG_ID,
    title: 'Client call recording',
    agenda: 'Recorded client call.',
    scheduledStart: '2026-11-26T15:30:00+05:00',
    scheduledEnd: '2026-11-26T16:15:00+05:00',
    organizerId: 'u-ceo',
    source: 'UPLOAD',
    status: 'AWAITING_SPEAKER_MAPPING',
    joinLink: null,
    participantIds: ['u-ceo', 'u-mkt'],
    createdAt: '2026-11-26T17:00:00+05:00',
  },
  {
    id: 'm-x',
    orgId: OTHER_ORG_ID,
    title: 'Other company board meeting',
    agenda: '',
    scheduledStart: '2026-11-20T09:00:00+05:00',
    scheduledEnd: '2026-11-20T10:00:00+05:00',
    organizerId: 'u-other',
    source: 'LIVE',
    status: 'COMPLETED',
    joinLink: '/meetings/m-x/join',
    participantIds: ['u-other'],
    createdAt: '2026-11-19T09:00:00+05:00',
  },
]

function task(fields: Partial<Task> & Pick<Task, 'id' | 'title' | 'status'>): Task {
  return {
    meetingId: 'm-1',
    orgId: MOCK_ORG_ID,
    description: '',
    ownerId: null,
    ownerSuggestedName: '',
    dueDate: null,
    sourceSegmentIds: [],
    reviewedBy: null,
    createdAt: '2026-11-24T12:00:00+05:00',
    ...fields,
  }
}

export const MOCK_TASKS: Task[] = [
  task({ id: 't-1', title: 'Prepare API draft', status: 'SUGGESTED', ownerId: 'u-emp' }),
  task({ id: 't-2', title: 'Update sprint board', status: 'APPROVED', ownerId: 'u-pm' }),
  task({ id: 't-3', title: 'Share design mockups', status: 'IN_PROGRESS', ownerId: 'u-emp' }),
  task({ id: 't-4', title: 'Send revised proposal', status: 'SUGGESTED', meetingId: 'm-2' }),
  task({ id: 't-x', title: 'Other org task', status: 'APPROVED', orgId: OTHER_ORG_ID }),
]
