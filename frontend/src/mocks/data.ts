import type {
  AuditLogEntry,
  Meeting,
  MeetingAnalysis,
  OrgSettings,
  Participant,
  Recording,
  SpeakerMapping,
  Task,
  TranscriptSegment,
} from '../types'
import { MOCK_ORG_ID } from './users'

/*
  Demo data for Nexora Technologies. Projects:
  - PayLink: a mobile wallet app (sprint work, Android OTP bug)
  - Zarai Bank: a client being onboarded to PayLink
  - AgriSense: a crop monitoring dashboard
  - Ramzan campaign: the marketing campaign for PayLink
  Times are Pakistan time (+05:00). "Today" in the demo is 29 November 2026.
*/

/**
 * A second organization. Its data must never reach Nexora users;
 * it only exists so tests can prove organization filtering works.
 */
export const OTHER_ORG_ID = 'org-other'

function meeting(fields: Omit<Meeting, 'orgId' | 'joinLink'>): Meeting {
  return {
    ...fields,
    orgId: MOCK_ORG_ID,
    joinLink: fields.source === 'LIVE' ? `/meetings/${fields.id}/join` : null,
  }
}

export const MOCK_MEETINGS: Meeting[] = [
  meeting({
    id: 'm-1',
    language: 'en',
    title: 'PayLink sprint 14 planning',
    agenda: 'Review sprint 13, pick sprint 14 stories, discuss the Android OTP bug.',
    scheduledStart: '2026-11-24T10:00:00+05:00',
    scheduledEnd: '2026-11-24T11:00:00+05:00',
    organizerId: 'u-pm',
    source: 'LIVE',
    status: 'COMPLETED',
    participantIds: ['u-pm', 'u-emp', 'u-ceo'],
    createdAt: '2026-11-20T09:15:00+05:00',
  }),
  meeting({
    id: 'm-2',
    language: 'mixed',
    title: 'Client call: Zarai Bank onboarding',
    agenda: 'Onboarding timeline, API documentation and pricing for the pilot.',
    scheduledStart: '2026-11-26T15:30:00+05:00',
    scheduledEnd: '2026-11-26T16:15:00+05:00',
    organizerId: 'u-ceo',
    source: 'UPLOAD',
    status: 'AWAITING_SPEAKER_MAPPING',
    participantIds: ['u-ceo', 'u-mkt'],
    createdAt: '2026-11-26T17:05:00+05:00',
  }),
  meeting({
    id: 'm-3',
    language: 'ur',
    title: 'Ramzan campaign review',
    agenda: 'Social media plan, website banners and budget for the PayLink Ramzan campaign.',
    scheduledStart: '2026-11-25T12:00:00+05:00',
    scheduledEnd: '2026-11-25T12:40:00+05:00',
    organizerId: 'u-ceo',
    source: 'LIVE',
    status: 'COMPLETED',
    participantIds: ['u-ceo', 'u-mkt', 'u-emp'],
    createdAt: '2026-11-21T10:00:00+05:00',
  }),
  meeting({
    id: 'm-4',
    language: 'en',
    title: 'Weekly engineering standup',
    agenda: 'Blockers and progress for PayLink and AgriSense.',
    scheduledStart: '2026-11-29T11:00:00+05:00',
    scheduledEnd: '2026-11-29T11:20:00+05:00',
    organizerId: 'u-pm',
    source: 'LIVE',
    status: 'LIVE',
    participantIds: ['u-pm', 'u-emp'],
    createdAt: '2026-11-22T09:00:00+05:00',
  }),
  meeting({
    id: 'm-5',
    language: 'en',
    title: 'AgriSense dashboard design review',
    agenda: 'Walk through the crop health screens and agree the first release scope.',
    scheduledStart: '2026-12-02T14:00:00+05:00',
    scheduledEnd: '2026-12-02T15:00:00+05:00',
    organizerId: 'u-pm',
    source: 'LIVE',
    status: 'SCHEDULED',
    participantIds: ['u-pm', 'u-emp', 'u-ceo', 'u-mkt'],
    createdAt: '2026-11-27T16:30:00+05:00',
  }),
  meeting({
    id: 'm-6',
    language: 'mixed',
    title: 'Vendor call: cloud hosting quote',
    agenda: 'Recorded call with the hosting vendor about the yearly plan.',
    scheduledStart: '2026-11-28T16:00:00+05:00',
    scheduledEnd: '2026-11-28T16:30:00+05:00',
    organizerId: 'u-ceo',
    source: 'UPLOAD',
    status: 'ANALYZING',
    participantIds: ['u-ceo', 'u-pm'],
    createdAt: '2026-11-28T17:00:00+05:00',
  }),
  {
    id: 'm-x',
    language: 'en',
    orgId: OTHER_ORG_ID,
    title: 'Other company board meeting',
    agenda: 'Must never be visible to Nexora users.',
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

/** Who joined the live meetings. Each one has their own audio track. */
export const MOCK_PARTICIPANTS: Record<string, Participant[]> = {
  'm-1': [
    {
      userId: 'u-pm',
      joinedAt: '2026-11-24T10:00:10+05:00',
      leftAt: '2026-11-24T10:58:00+05:00',
      trackFile: 'recordings/m-1/u-pm.ogg',
    },
    {
      userId: 'u-emp',
      joinedAt: '2026-11-24T10:01:30+05:00',
      leftAt: '2026-11-24T10:58:00+05:00',
      trackFile: 'recordings/m-1/u-emp.ogg',
    },
    {
      userId: 'u-ceo',
      joinedAt: '2026-11-24T10:05:00+05:00',
      leftAt: '2026-11-24T10:40:00+05:00',
      trackFile: 'recordings/m-1/u-ceo.ogg',
    },
  ],
  'm-3': [
    {
      userId: 'u-ceo',
      joinedAt: '2026-11-25T12:00:00+05:00',
      leftAt: '2026-11-25T12:38:00+05:00',
      trackFile: 'recordings/m-3/u-ceo.ogg',
    },
    {
      userId: 'u-mkt',
      joinedAt: '2026-11-25T12:00:40+05:00',
      leftAt: '2026-11-25T12:38:00+05:00',
      trackFile: 'recordings/m-3/u-mkt.ogg',
    },
    // Invited but did not join.
    { userId: 'u-emp', joinedAt: null, leftAt: null, trackFile: null },
  ],
  'm-4': [
    {
      userId: 'u-pm',
      joinedAt: '2026-11-29T11:00:05+05:00',
      leftAt: null,
      trackFile: 'recordings/m-4/u-pm.ogg',
    },
    {
      userId: 'u-emp',
      joinedAt: '2026-11-29T11:01:00+05:00',
      leftAt: null,
      trackFile: 'recordings/m-4/u-emp.ogg',
    },
  ],
}

export const MOCK_RECORDINGS: Recording[] = [
  {
    id: 'r-1',
    meetingId: 'm-1',
    source: 'LIVE',
    files: ['recordings/m-1/u-pm.ogg', 'recordings/m-1/u-emp.ogg', 'recordings/m-1/u-ceo.ogg'],
    durationSec: 3470,
    consentConfirmed: true,
  },
  {
    id: 'r-2',
    meetingId: 'm-2',
    source: 'UPLOAD',
    files: ['uploads/m-2/zarai-bank-call.m4a'],
    durationSec: 2580,
    consentConfirmed: true,
  },
  {
    id: 'r-3',
    meetingId: 'm-3',
    source: 'LIVE',
    files: ['recordings/m-3/u-ceo.ogg', 'recordings/m-3/u-mkt.ogg'],
    durationSec: 2280,
    consentConfirmed: true,
  },
  {
    id: 'r-6',
    meetingId: 'm-6',
    source: 'UPLOAD',
    files: ['uploads/m-6/hosting-vendor-call.mp3'],
    durationSec: 1740,
    consentConfirmed: true,
  },
]

type SegmentFields = Omit<TranscriptSegment, 'id' | 'meetingId' | 'overlap'> & {
  overlap?: boolean
}

function segments(meetingId: string, list: SegmentFields[]): TranscriptSegment[] {
  return list.map((fields, index) => ({
    id: `${meetingId}-s${index + 1}`,
    meetingId,
    overlap: false,
    ...fields,
  }))
}

export const MOCK_TRANSCRIPTS: Record<string, TranscriptSegment[]> = {
  // Live meeting in English: every segment belongs to a signed-in user.
  'm-1': segments('m-1', [
    {
      startSec: 12,
      endSec: 24,
      language: 'en',
      speakerUserId: 'u-pm',
      text: 'Good morning. Sprint 13 closed with 21 of 24 points done, so the carry-over is small.',
    },
    {
      startSec: 25,
      endSec: 41,
      language: 'en',
      speakerUserId: 'u-emp',
      text: 'The OTP timeout on Android is still open. It fails when the app goes to the background.',
    },
    {
      startSec: 42,
      endSec: 55,
      language: 'en',
      speakerUserId: 'u-pm',
      text: 'Hamza, keep that as the top item and aim to fix it by Wednesday.',
    },
    {
      startSec: 56,
      endSec: 74,
      language: 'en',
      speakerUserId: 'u-ceo',
      text: 'Zarai Bank wants the wallet top-up API before their pilot. We should freeze that API this sprint.',
    },
    {
      startSec: 75,
      endSec: 88,
      language: 'en',
      speakerUserId: 'u-emp',
      text: 'I can draft the OpenAPI spec for the top-up endpoints by Friday.',
    },
    {
      startSec: 89,
      endSec: 103,
      language: 'en',
      speakerUserId: 'u-pm',
      text: 'Agreed. I will update the sprint board after this call.',
    },
    {
      startSec: 104,
      endSec: 118,
      language: 'en',
      speakerUserId: 'u-emp',
      text: 'Should we also move CI to a new provider? The builds are slow.',
      overlap: true,
    },
    {
      startSec: 105,
      endSec: 120,
      language: 'en',
      speakerUserId: 'u-ceo',
      text: 'Not this sprint. The pilot comes first.',
      overlap: true,
    },
  ]),

  // Uploaded call, mixed Urdu and English. Diarization gave anonymous labels;
  // speakerUserId is empty until speaker mapping is done.
  'm-2': segments('m-2', [
    {
      startSec: 5,
      endSec: 17,
      language: 'mixed',
      speakerLabel: 'SPEAKER_00',
      text: 'Thank you for joining. Aaj hum onboarding timeline final karna chahte hain.',
    },
    {
      startSec: 18,
      endSec: 33,
      language: 'mixed',
      speakerLabel: 'SPEAKER_01',
      text: 'Ji bilkul. Hamari compliance team ko API documentation chahiye before the pilot.',
    },
    {
      startSec: 34,
      endSec: 49,
      language: 'mixed',
      speakerLabel: 'SPEAKER_00',
      text: 'Documentation hum is hafte share kar dein ge, aur pilot January mein start ho sakta hai.',
    },
    {
      startSec: 50,
      endSec: 64,
      language: 'mixed',
      speakerLabel: 'SPEAKER_02',
      text: 'Pricing ke bare mein, we will send a revised proposal with the volume discount.',
      overlap: true,
    },
    {
      startSec: 52,
      endSec: 58,
      language: 'mixed',
      speakerLabel: 'SPEAKER_01',
      text: 'Haan, discount hamare liye zaroori hai.',
      overlap: true,
    },
  ]),

  // Live meeting in Urdu.
  'm-3': segments('m-3', [
    {
      startSec: 3,
      endSec: 12,
      language: 'ur',
      speakerUserId: 'u-ceo',
      text: 'السلام علیکم۔ آج ہم رمضان مہم کی تیاری پر بات کریں گے۔',
    },
    {
      startSec: 13,
      endSec: 27,
      language: 'ur',
      speakerUserId: 'u-mkt',
      text: 'سوشل میڈیا پوسٹس کا پہلا سیٹ اگلے جمعہ تک تیار ہو جائے گا۔',
    },
    {
      startSec: 28,
      endSec: 41,
      language: 'ur',
      speakerUserId: 'u-ceo',
      text: 'بجٹ میں دس فیصد اضافہ ممکن ہے، لیکن مجھے تفصیلی منصوبہ چاہیے۔',
    },
    {
      startSec: 42,
      endSec: 51,
      language: 'ur',
      speakerUserId: 'u-mkt',
      text: 'ٹھیک ہے، میں جمعرات تک منصوبہ بھیج دوں گا۔',
    },
    {
      startSec: 52,
      endSec: 63,
      language: 'ur',
      speakerUserId: 'u-ceo',
      text: 'ویب سائٹ کے بینر حمزہ ڈیزائن کریں گے۔',
    },
  ]),
}

/** Speaker mapping for uploads. All labels start unmapped. */
export const MOCK_SPEAKER_MAPPINGS: Record<string, SpeakerMapping[]> = {
  'm-2': [
    { label: 'SPEAKER_00', userId: null, markUnknown: false },
    { label: 'SPEAKER_01', userId: null, markUnknown: false },
    { label: 'SPEAKER_02', userId: null, markUnknown: false },
  ],
}

export const MOCK_ANALYSES: Record<string, MeetingAnalysis> = {
  'm-1': {
    meetingId: 'm-1',
    summary:
      'Sprint 13 closed with 21 of 24 points. The Android OTP timeout stays the top priority. ' +
      'The wallet top-up API will be frozen this sprint for the Zarai Bank pilot. ' +
      'Moving CI to a new provider was postponed.',
    decisions: [
      { id: 'd-1', text: 'Freeze the wallet top-up API in sprint 14.', segmentIds: ['m-1-s4'] },
      { id: 'd-2', text: 'Do not change the CI provider this sprint.', segmentIds: ['m-1-s8'] },
    ],
    risks: [
      {
        id: 'k-1',
        text: 'Zarai Bank pilot slips if the OTP bug is not fixed by Wednesday.',
        severity: 'HIGH',
      },
      { id: 'k-2', text: 'Slow CI builds reduce how much the team can ship.', severity: 'LOW' },
    ],
    generatedAt: '2026-11-24T11:20:00+05:00',
  },
  'm-3': {
    meetingId: 'm-3',
    summary:
      'The Ramzan campaign social media posts will be ready next Friday. A 10% budget ' +
      'increase is possible once a detailed plan is shared. Hamza will design the website banners.',
    decisions: [
      {
        id: 'd-3',
        text: 'Budget can grow by 10% after the detailed plan is approved.',
        segmentIds: ['m-3-s3'],
      },
    ],
    risks: [
      {
        id: 'k-3',
        text: 'Campaign start is late if the detailed plan is not sent by Thursday.',
        severity: 'MEDIUM',
      },
    ],
    generatedAt: '2026-11-25T13:05:00+05:00',
  },
}

function task(fields: Omit<Task, 'orgId' | 'createdAt'> & { createdAt?: string }): Task {
  return { orgId: MOCK_ORG_ID, createdAt: '2026-11-24T11:20:00+05:00', ...fields }
}

/** At least one task in every status. */
export const MOCK_TASKS: Task[] = [
  task({
    id: 't-1',
    meetingId: 'm-1',
    title: 'Draft OpenAPI spec for wallet top-up endpoints',
    description: 'Cover top-up, balance and transaction history for the Zarai Bank pilot.',
    ownerId: 'u-emp',
    ownerSuggestedName: 'Hamza',
    dueDate: '2026-11-27T18:00:00+05:00',
    status: 'SUGGESTED',
    sourceSegmentIds: ['m-1-s5'],
    reviewedBy: null,
  }),
  task({
    id: 't-2',
    meetingId: 'm-1',
    title: 'Update the sprint 14 board',
    description: 'Move the picked stories into sprint 14 and close sprint 13.',
    ownerId: 'u-pm',
    ownerSuggestedName: 'Bilal',
    dueDate: '2026-11-24T17:00:00+05:00',
    status: 'APPROVED',
    sourceSegmentIds: ['m-1-s6'],
    reviewedBy: 'u-ceo',
  }),
  task({
    id: 't-3',
    meetingId: 'm-1',
    title: 'Fix OTP timeout on Android',
    description: 'OTP verification fails after the app goes to the background.',
    ownerId: 'u-emp',
    ownerSuggestedName: 'Hamza',
    dueDate: '2026-11-26T18:00:00+05:00',
    status: 'IN_PROGRESS',
    sourceSegmentIds: ['m-1-s2', 'm-1-s3'],
    reviewedBy: 'u-pm',
  }),
  task({
    id: 't-4',
    meetingId: 'm-3',
    title: 'Send the detailed Ramzan campaign plan',
    description: 'Channels, timeline and budget split, needed before the budget increase.',
    // The resolver could not match the name with confidence, so a reviewer must pick.
    ownerId: null,
    ownerSuggestedName: 'Usman',
    dueDate: '2026-11-26T18:00:00+05:00',
    status: 'SUGGESTED',
    sourceSegmentIds: ['m-3-s4'],
    reviewedBy: null,
    createdAt: '2026-11-25T13:05:00+05:00',
  }),
  task({
    id: 't-5',
    meetingId: 'm-3',
    title: 'Prepare first set of campaign social media posts',
    description: 'Facebook and Instagram posts for the first Ramzan week.',
    ownerId: 'u-mkt',
    ownerSuggestedName: 'Usman',
    dueDate: '2026-11-27T18:00:00+05:00',
    status: 'COMPLETED',
    sourceSegmentIds: ['m-3-s2'],
    reviewedBy: 'u-ceo',
    createdAt: '2026-11-25T13:05:00+05:00',
  }),
  task({
    id: 't-6',
    meetingId: 'm-1',
    title: 'Move CI to a new provider',
    description: 'Suggested from the discussion about slow builds.',
    ownerId: 'u-emp',
    ownerSuggestedName: 'Hamza',
    dueDate: null,
    status: 'REJECTED',
    sourceSegmentIds: ['m-1-s7'],
    reviewedBy: 'u-pm',
  }),
  task({
    id: 't-7',
    meetingId: 'm-3',
    title: 'Design Ramzan website banners',
    description: 'Home page and app store banners in English and Urdu.',
    ownerId: 'u-emp',
    ownerSuggestedName: 'Hamza',
    dueDate: '2026-12-03T18:00:00+05:00',
    status: 'APPROVED',
    sourceSegmentIds: ['m-3-s5'],
    reviewedBy: 'u-ceo',
    createdAt: '2026-11-25T13:05:00+05:00',
  }),
  {
    id: 't-x',
    meetingId: 'm-x',
    orgId: OTHER_ORG_ID,
    title: 'Task from another organization',
    description: '',
    ownerId: 'u-other',
    ownerSuggestedName: '',
    dueDate: null,
    status: 'APPROVED',
    sourceSegmentIds: [],
    reviewedBy: null,
    createdAt: '2026-11-20T10:00:00+05:00',
  },
]

/** Newest first, like the real audit log. Action names follow the wireframes. */
export const MOCK_AUDIT_LOG: AuditLogEntry[] = [
  entry('a-9', 'u-admin', 'settings_changed', 'Retention', '2026-11-29T10:21:00+05:00'),
  entry('a-8', 'u-hr', 'login_succeeded', '-', '2026-11-29T09:58:00+05:00'),
  entry(
    'a-7',
    'u-ceo',
    'recording_uploaded',
    'Vendor call: cloud hosting quote',
    '2026-11-28T17:01:00+05:00',
  ),
  entry('a-6', 'u-admin', 'user_invited', 'Areeba Shah', '2026-11-27T10:00:00+05:00'),
  entry('a-5', null, 'login_failed', 'omar@omis.test', '2026-11-26T08:03:00+05:00'),
  entry(
    'a-4',
    'u-ceo',
    'task_approved',
    'Design Ramzan website banners',
    '2026-11-25T14:10:00+05:00',
  ),
  entry('a-3', 'u-pm', 'task_rejected', 'Move CI to a new provider', '2026-11-24T12:02:00+05:00'),
  entry('a-2', 'u-admin', 'user_deactivated', 'Omar Farooq', '2026-11-20T16:30:00+05:00'),
  entry('a-1', 'u-admin', 'role_changed', 'Usman Tariq', '2026-09-02T10:00:00+05:00'),
]

function entry(
  id: string,
  actorId: string | null,
  action: string,
  target: string,
  at: string,
): AuditLogEntry {
  return { id, actorId, action, target, at }
}

export const MOCK_SETTINGS: OrgSettings = {
  organizationName: 'Nexora Technologies',
  retentionDays: 30,
  consentText:
    'This meeting will be recorded and transcribed. By continuing you agree to be recorded.',
  defaultLanguage: 'mixed',
}
