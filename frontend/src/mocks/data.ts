import type {
  AuditEvent,
  MeetingAnalysis,
  Notification,
  OrgSettings,
  Recording,
  TaskHistoryEntry,
  TranscriptSegment,
} from '../types'
import type { AttendanceRecord, MeetingRecord, TaskRecord } from './records'
import { MOCK_ORG_ID } from './users'

/*
  Demo data for Nexora Technologies. Projects:
  - PayLink: a mobile wallet app (sprint work, Android OTP bug)
  - Zarai Bank: a client being onboarded to PayLink
  - AgriSense: a crop monitoring dashboard
  - Ramzan campaign: the marketing campaign for PayLink
  Times are UTC (CI-05); the app shows them in Pakistan time.
  "Today" in the demo is 29 November 2026.
*/

/**
 * A second organization. Its data must never reach Nexora users;
 * it only exists so tests can prove organization filtering works.
 */
export const OTHER_ORG_ID = 'org-other'

function meeting(
  fields: Omit<MeetingRecord, 'orgId' | 'startedAt' | 'endedAt'> &
    Partial<Pick<MeetingRecord, 'startedAt' | 'endedAt' | 'orgId'>>,
): MeetingRecord {
  return { orgId: MOCK_ORG_ID, startedAt: null, endedAt: null, ...fields }
}

/** A short daily meeting that starts about now, so hosting can be tried in the demo. */
const checkInStart = new Date(Date.now() - 2 * 60_000).toISOString()

export const MOCK_MEETINGS: MeetingRecord[] = [
  meeting({
    id: 'm-1',
    title: 'PayLink sprint 14 planning',
    agenda: 'Review sprint 13, pick sprint 14 stories, discuss the Android OTP bug.',
    scheduledStart: '2026-11-24T05:00:00Z',
    expectedMinutes: 60,
    language: 'en',
    status: 'ENDED',
    organizerId: 'u-pm',
    participantIds: ['u-pm', 'u-emp', 'u-ceo'],
    startedAt: '2026-11-24T05:00:10Z',
    endedAt: '2026-11-24T05:58:00Z',
    createdAt: '2026-11-20T04:15:00Z',
  }),
  meeting({
    id: 'm-2',
    title: 'Client call: Zarai Bank onboarding',
    agenda: 'Onboarding timeline, API documentation and pricing for the pilot.',
    scheduledStart: '2026-11-26T10:30:00Z',
    expectedMinutes: 45,
    language: 'mixed',
    status: 'ENDED',
    organizerId: 'u-ceo',
    participantIds: ['u-ceo', 'u-mkt'],
    createdAt: '2026-11-25T12:05:00Z',
  }),
  meeting({
    id: 'm-3',
    title: 'Ramzan campaign review',
    agenda: 'Social media plan, website banners and budget for the PayLink Ramzan campaign.',
    scheduledStart: '2026-11-25T07:00:00Z',
    expectedMinutes: 40,
    language: 'ur',
    status: 'ENDED',
    organizerId: 'u-mkt',
    participantIds: ['u-mkt', 'u-ceo', 'u-emp', 'u-hr'],
    startedAt: '2026-11-25T07:00:00Z',
    endedAt: '2026-11-25T07:38:00Z',
    createdAt: '2026-11-21T05:00:00Z',
  }),
  meeting({
    id: 'm-4',
    title: 'Weekly engineering standup',
    agenda: 'Blockers and progress for PayLink and AgriSense.',
    scheduledStart: '2026-11-29T06:00:00Z',
    expectedMinutes: 20,
    language: 'en',
    status: 'IN_PROGRESS',
    organizerId: 'u-pm',
    participantIds: ['u-pm', 'u-emp', 'u-hr'],
    startedAt: '2026-11-29T06:00:05Z',
    createdAt: '2026-11-22T04:00:00Z',
  }),
  meeting({
    id: 'm-5',
    title: 'AgriSense dashboard design review',
    agenda: 'Walk through the crop health screens and agree the first release scope.',
    scheduledStart: '2026-12-02T09:00:00Z',
    expectedMinutes: 60,
    language: 'en',
    status: 'SCHEDULED',
    organizerId: 'u-pm',
    participantIds: ['u-pm', 'u-emp', 'u-ceo', 'u-mkt'],
    createdAt: '2026-11-27T11:30:00Z',
  }),
  meeting({
    id: 'm-6',
    title: 'Vendor call: cloud hosting quote',
    agenda: 'Recorded call with the hosting vendor about the yearly plan.',
    scheduledStart: '2026-11-28T11:00:00Z',
    expectedMinutes: 30,
    language: 'mixed',
    status: 'ENDED',
    organizerId: 'u-ceo',
    participantIds: ['u-ceo', 'u-pm'],
    createdAt: '2026-11-27T12:00:00Z',
  }),
  meeting({
    id: 'm-7',
    title: 'Office move planning',
    agenda: 'Seating plan and moving day for the new Blue Area office.',
    scheduledStart: '2026-12-01T06:00:00Z',
    expectedMinutes: 30,
    language: 'en',
    status: 'CANCELLED',
    organizerId: 'u-hr',
    participantIds: ['u-hr', 'u-emp', 'u-pm'],
    createdAt: '2026-11-23T05:00:00Z',
  }),
  meeting({
    id: 'm-8',
    title: 'Q4 budget review',
    agenda: 'Recorded in the board room: spending against the Q4 plan.',
    scheduledStart: '2026-11-27T08:00:00Z',
    expectedMinutes: 50,
    language: 'en',
    status: 'ENDED',
    organizerId: 'u-ceo',
    participantIds: ['u-ceo', 'u-pm', 'u-mkt'],
    createdAt: '2026-11-24T06:00:00Z',
  }),
  meeting({
    id: 'm-9',
    title: 'Supplier visit debrief',
    agenda: 'Held in the meeting room; the phone recording is still to be uploaded.',
    scheduledStart: '2026-11-27T10:00:00Z',
    expectedMinutes: 30,
    language: 'mixed',
    status: 'SCHEDULED',
    organizerId: 'u-pm',
    participantIds: ['u-pm', 'u-emp', 'u-mkt'],
    createdAt: '2026-11-25T09:00:00Z',
  }),
  meeting({
    id: 'm-10',
    title: 'Daily check-in',
    agenda: 'Fifteen minutes: what is done, what is next, what is blocked.',
    scheduledStart: checkInStart,
    expectedMinutes: 15,
    language: 'en',
    status: 'SCHEDULED',
    organizerId: 'u-pm',
    participantIds: ['u-pm', 'u-emp', 'u-hr'],
    createdAt: '2026-11-28T04:00:00Z',
  }),
  meeting({
    id: 'm-x',
    orgId: OTHER_ORG_ID,
    title: 'Other company board meeting',
    agenda: 'Must never be visible to Nexora users.',
    scheduledStart: '2026-11-20T04:00:00Z',
    expectedMinutes: 60,
    language: 'en',
    status: 'ENDED',
    organizerId: 'u-other',
    participantIds: ['u-other'],
    createdAt: '2026-11-19T04:00:00Z',
  }),
]

function attended(
  meetingId: string,
  userId: string,
  joined: string | null,
  left: string | null,
  extra: Partial<AttendanceRecord> = {},
): AttendanceRecord {
  return {
    meetingId,
    userId,
    noticeAckAt: joined,
    firstJoinedAt: joined,
    lastLeftAt: left,
    muted: false,
    listener: false,
    ...extra,
  }
}

/** Who joined the live meetings, with notice acknowledgement and times (FR-MM-23). */
export const MOCK_ATTENDANCE: AttendanceRecord[] = [
  attended('m-1', 'u-pm', '2026-11-24T05:00:10Z', '2026-11-24T05:58:00Z'),
  attended('m-1', 'u-emp', '2026-11-24T05:01:30Z', '2026-11-24T05:58:00Z'),
  attended('m-1', 'u-ceo', '2026-11-24T05:05:00Z', '2026-11-24T05:40:00Z'),
  attended('m-3', 'u-mkt', '2026-11-25T07:00:00Z', '2026-11-25T07:38:00Z'),
  attended('m-3', 'u-ceo', '2026-11-25T07:00:40Z', '2026-11-25T07:38:00Z'),
  attended('m-4', 'u-pm', '2026-11-29T06:00:05Z', null),
  attended('m-4', 'u-emp', '2026-11-29T06:01:00Z', null, { muted: true }),
]

function recording(
  fields: Partial<Recording> &
    Pick<Recording, 'id' | 'meetingId' | 'source' | 'status' | 'createdAt'>,
): Recording {
  return {
    failedStage: null,
    errorMessage: null,
    originalName: null,
    format: null,
    sizeBytes: null,
    durationSeconds: null,
    consentConfirmedAt: null,
    incomplete: false,
    fileDeleted: false,
    ...fields,
  }
}

export const MOCK_RECORDINGS: Recording[] = [
  recording({
    id: 'r-1',
    meetingId: 'm-1',
    source: 'LIVE',
    status: 'READY',
    durationSeconds: 3470,
    createdAt: '2026-11-24T05:58:00Z',
  }),
  recording({
    id: 'r-2',
    meetingId: 'm-2',
    source: 'UPLOAD',
    status: 'AWAITING_SPEAKER_MAPPING',
    originalName: 'zarai-bank-call.m4a',
    format: 'm4a',
    sizeBytes: 41_900_000,
    durationSeconds: 2580,
    consentConfirmedAt: '2026-11-26T12:05:00Z',
    createdAt: '2026-11-26T12:05:00Z',
  }),
  recording({
    id: 'r-3',
    meetingId: 'm-3',
    source: 'LIVE',
    status: 'READY',
    durationSeconds: 2280,
    createdAt: '2026-11-25T07:38:00Z',
  }),
  recording({
    id: 'r-6',
    meetingId: 'm-6',
    source: 'UPLOAD',
    status: 'ANALYZING',
    originalName: 'hosting-vendor-call.mp3',
    format: 'mp3',
    sizeBytes: 27_800_000,
    durationSeconds: 1740,
    consentConfirmedAt: '2026-11-28T12:00:00Z',
    createdAt: '2026-11-28T12:00:00Z',
  }),
  recording({
    id: 'r-8',
    meetingId: 'm-8',
    source: 'UPLOAD',
    status: 'FAILED',
    failedStage: 'transcribe',
    errorMessage: 'No speech detected',
    originalName: 'board-room-q4.wav',
    format: 'wav',
    sizeBytes: 96_000_000,
    durationSeconds: 3000,
    consentConfirmedAt: '2026-11-27T09:10:00Z',
    createdAt: '2026-11-27T09:10:00Z',
  }),
]

type SegmentFields = Pick<TranscriptSegment, 'startMs' | 'endMs' | 'text' | 'language'> &
  Partial<TranscriptSegment>

function segments(meetingId: string, list: SegmentFields[]): TranscriptSegment[] {
  return list.map((fields, index) => ({
    id: `${meetingId}-s${index + 1}`,
    meetingId,
    seq: index + 1,
    speakerUserId: null,
    speakerLabel: null,
    speakerConfirmed: true,
    confidence: 0.92,
    lowConfidence: false,
    isOverlap: false,
    ...fields,
  }))
}

export const MOCK_TRANSCRIPTS: Record<string, TranscriptSegment[]> = {
  // Live meeting in English: every segment belongs to a signed-in user (BR-19).
  'm-1': segments('m-1', [
    {
      startMs: 12_000,
      endMs: 24_000,
      language: 'en',
      speakerUserId: 'u-pm',
      text: 'Good morning. Sprint 13 closed with 21 of 24 points done, so the carry-over is small.',
    },
    {
      startMs: 25_000,
      endMs: 41_000,
      language: 'en',
      speakerUserId: 'u-emp',
      text: 'The OTP timeout on Android is still open. It fails when the app goes to the background.',
    },
    {
      startMs: 42_000,
      endMs: 55_000,
      language: 'en',
      speakerUserId: 'u-pm',
      text: 'Hamza, keep that as the top item and aim to fix it by Wednesday.',
    },
    {
      startMs: 56_000,
      endMs: 74_000,
      language: 'en',
      speakerUserId: 'u-ceo',
      text: 'Zarai Bank wants the wallet top-up API before their pilot. We should freeze that API this sprint.',
    },
    {
      startMs: 75_000,
      endMs: 88_000,
      language: 'en',
      speakerUserId: 'u-emp',
      text: 'I can draft the OpenAPI spec for the top-up endpoints by Friday.',
    },
    {
      startMs: 89_000,
      endMs: 103_000,
      language: 'en',
      speakerUserId: 'u-pm',
      text: 'Agreed. I will update the sprint board after this call.',
      confidence: 0.58,
      lowConfidence: true,
    },
    {
      startMs: 104_000,
      endMs: 118_000,
      language: 'en',
      speakerUserId: 'u-emp',
      text: 'Should we also move CI to a new provider? The builds are slow.',
      isOverlap: true,
    },
    {
      startMs: 105_000,
      endMs: 120_000,
      language: 'en',
      speakerUserId: 'u-ceo',
      text: 'Not this sprint. The pilot comes first.',
      isOverlap: true,
    },
  ]),

  // Uploaded call, mixed Urdu and English. Diarization gave anonymous labels;
  // the speakers are unconfirmed until the organizer maps them (UI-07).
  'm-2': segments('m-2', [
    {
      startMs: 5_000,
      endMs: 17_000,
      language: 'mixed',
      speakerLabel: 'SPEAKER_00',
      speakerConfirmed: false,
      text: 'Thank you for joining. Aaj hum onboarding timeline final karna chahte hain.',
    },
    {
      startMs: 18_000,
      endMs: 33_000,
      language: 'mixed',
      speakerLabel: 'SPEAKER_01',
      speakerConfirmed: false,
      text: 'Ji bilkul. Hamari compliance team ko API documentation chahiye before the pilot.',
    },
    {
      startMs: 34_000,
      endMs: 49_000,
      language: 'mixed',
      speakerLabel: 'SPEAKER_00',
      speakerConfirmed: false,
      text: 'Documentation hum is hafte share kar dein ge, aur pilot January mein start ho sakta hai.',
    },
    {
      startMs: 50_000,
      endMs: 64_000,
      language: 'mixed',
      speakerLabel: 'SPEAKER_02',
      speakerConfirmed: false,
      text: 'Pricing ke bare mein, we will send a revised proposal with the volume discount.',
      isOverlap: true,
    },
    {
      startMs: 52_000,
      endMs: 58_000,
      language: 'mixed',
      speakerLabel: 'SPEAKER_01',
      speakerConfirmed: false,
      text: 'Haan, discount hamare liye zaroori hai.',
      isOverlap: true,
    },
  ]),

  // Live meeting in Urdu.
  'm-3': segments('m-3', [
    {
      startMs: 3_000,
      endMs: 12_000,
      language: 'ur',
      speakerUserId: 'u-mkt',
      text: 'السلام علیکم۔ آج ہم رمضان مہم کی تیاری پر بات کریں گے۔',
    },
    {
      startMs: 13_000,
      endMs: 27_000,
      language: 'ur',
      speakerUserId: 'u-mkt',
      text: 'سوشل میڈیا پوسٹس کا پہلا سیٹ اگلے جمعہ تک تیار ہو جائے گا۔',
    },
    {
      startMs: 28_000,
      endMs: 41_000,
      language: 'ur',
      speakerUserId: 'u-ceo',
      text: 'بجٹ میں دس فیصد اضافہ ممکن ہے، لیکن مجھے تفصیلی منصوبہ چاہیے۔',
    },
    {
      startMs: 42_000,
      endMs: 51_000,
      language: 'ur',
      speakerUserId: 'u-mkt',
      text: 'ٹھیک ہے، میں جمعرات تک منصوبہ بھیج دوں گا۔',
    },
    {
      startMs: 52_000,
      endMs: 63_000,
      language: 'ur',
      speakerUserId: 'u-ceo',
      text: 'ویب سائٹ کے بینر حمزہ ڈیزائن کریں گے۔',
    },
  ]),
}

/** Speaker mapping of uploads: label -> user id, null for Unknown. Unmapped labels are absent. */
export const MOCK_SPEAKER_MAPPINGS: Record<string, Record<string, string | null>> = {
  'm-2': {},
}

export const MOCK_ANALYSES: Record<string, MeetingAnalysis> = {
  'm-1': {
    meetingId: 'm-1',
    runNumber: 1,
    summary:
      'Sprint 13 closed with 21 of 24 points. The Android OTP timeout stays the top priority. ' +
      'The wallet top-up API will be frozen this sprint for the Zarai Bank pilot. ' +
      'Moving CI to a new provider was postponed.',
    language: 'en',
    decisions: [
      {
        id: 'd-1',
        statement: 'Freeze the wallet top-up API in sprint 14.',
        sourceSegmentIds: ['m-1-s4'],
      },
      {
        id: 'd-2',
        statement: 'Do not change the CI provider this sprint.',
        sourceSegmentIds: ['m-1-s8'],
      },
    ],
    risks: [
      {
        id: 'k-1',
        description: 'Zarai Bank pilot slips if the OTP bug is not fixed by Wednesday.',
        raisedBy: 'Hamza Raza',
        sourceSegmentIds: ['m-1-s2', 'm-1-s3'],
      },
      {
        id: 'k-2',
        description: 'Slow CI builds reduce how much the team can ship.',
        raisedBy: 'Hamza Raza',
        sourceSegmentIds: ['m-1-s7'],
      },
    ],
    modelName: 'mock-language-model',
    modelVersion: '1',
    promptVersion: 'analysis-v1',
    createdAt: '2026-11-24T06:20:00Z',
  },
  'm-3': {
    meetingId: 'm-3',
    runNumber: 1,
    summary:
      'The Ramzan campaign social media posts will be ready next Friday. A 10% budget ' +
      'increase is possible once a detailed plan is shared. Hamza will design the website banners.',
    language: 'en',
    decisions: [
      {
        id: 'd-3',
        statement: 'Budget can grow by 10% after the detailed plan is approved.',
        sourceSegmentIds: ['m-3-s3'],
      },
    ],
    risks: [
      {
        id: 'k-3',
        description: 'Campaign start is late if the detailed plan is not sent by Thursday.',
        raisedBy: 'Ayesha Khan',
        sourceSegmentIds: ['m-3-s3', 'm-3-s4'],
      },
    ],
    modelName: 'mock-language-model',
    modelVersion: '1',
    promptVersion: 'analysis-v1',
    createdAt: '2026-11-25T08:05:00Z',
  },
}

function task(
  fields: Partial<TaskRecord> & Pick<TaskRecord, 'id' | 'meetingId' | 'title' | 'status'>,
): TaskRecord {
  return {
    orgId: MOCK_ORG_ID,
    description: '',
    ownerId: null,
    suggestedOwnerId: null,
    ownerReason: null,
    ownerCandidates: [],
    ownerNeeded: false,
    dueDate: null,
    origin: 'SYSTEM',
    rejectReason: null,
    sourceSegmentIds: [],
    createdAt: '2026-11-24T06:20:00Z',
    updatedAt: '2026-11-24T06:20:00Z',
    ...fields,
  }
}

/** At least one task in every status. */
export const MOCK_TASKS: TaskRecord[] = [
  task({
    id: 't-1',
    meetingId: 'm-1',
    title: 'Draft OpenAPI spec for wallet top-up endpoints',
    description: 'Cover top-up, balance and transaction history for the Zarai Bank pilot.',
    suggestedOwnerId: 'u-emp',
    ownerId: 'u-emp',
    ownerReason:
      'Speaker made the commitment: "I can draft the OpenAPI spec for the top-up endpoints by Friday."',
    dueDate: '2026-11-27',
    status: 'SUGGESTED',
    sourceSegmentIds: ['m-1-s5'],
  }),
  task({
    id: 't-2',
    meetingId: 'm-1',
    title: 'Update the sprint 14 board',
    description: 'Move the picked stories into sprint 14 and close sprint 13.',
    ownerId: 'u-pm',
    suggestedOwnerId: 'u-pm',
    ownerReason: 'Speaker made the commitment: "I will update the sprint board after this call."',
    dueDate: '2026-11-24',
    status: 'APPROVED',
    sourceSegmentIds: ['m-1-s6'],
  }),
  task({
    id: 't-3',
    meetingId: 'm-1',
    title: 'Fix OTP timeout on Android',
    description: 'OTP verification fails after the app goes to the background.',
    ownerId: 'u-emp',
    suggestedOwnerId: 'u-emp',
    ownerReason: 'Named in the request: "Hamza, keep that as the top item."',
    dueDate: '2026-11-26',
    status: 'IN_PROGRESS',
    sourceSegmentIds: ['m-1-s2', 'm-1-s3'],
  }),
  task({
    id: 't-4',
    meetingId: 'm-3',
    title: 'Send the detailed Ramzan campaign plan',
    description: 'Channels, timeline and budget split, needed before the budget increase.',
    ownerNeeded: true,
    ownerReason: 'The commitment was made, but the confidence was below the threshold.',
    dueDate: '2026-11-26',
    status: 'SUGGESTED',
    sourceSegmentIds: ['m-3-s4'],
    createdAt: '2026-11-25T08:05:00Z',
    updatedAt: '2026-11-25T08:05:00Z',
  }),
  task({
    id: 't-5',
    meetingId: 'm-3',
    title: 'Prepare first set of campaign social media posts',
    description: 'Facebook and Instagram posts for the first Ramzan week.',
    ownerId: 'u-mkt',
    suggestedOwnerId: 'u-mkt',
    dueDate: '2026-11-27',
    status: 'COMPLETED',
    sourceSegmentIds: ['m-3-s2'],
    createdAt: '2026-11-25T08:05:00Z',
    updatedAt: '2026-11-27T10:00:00Z',
  }),
  task({
    id: 't-6',
    meetingId: 'm-1',
    title: 'Move CI to a new provider',
    description: 'Suggested from the discussion about slow builds.',
    suggestedOwnerId: 'u-emp',
    status: 'REJECTED',
    rejectReason: 'Postponed: the pilot comes first.',
    sourceSegmentIds: ['m-1-s7'],
  }),
  task({
    id: 't-7',
    meetingId: 'm-3',
    title: 'Design Ramzan website banners',
    description: 'Home page and app store banners in English and Urdu.',
    ownerId: 'u-emp',
    suggestedOwnerId: 'u-emp',
    ownerReason: 'Named in the statement: "Hamza will design the website banners."',
    dueDate: '2026-12-03',
    status: 'APPROVED',
    sourceSegmentIds: ['m-3-s5'],
    createdAt: '2026-11-25T08:05:00Z',
    updatedAt: '2026-11-25T09:10:00Z',
  }),
  task({
    id: 't-x',
    orgId: OTHER_ORG_ID,
    meetingId: 'm-x',
    title: 'Task from another organization',
    ownerId: 'u-other',
    status: 'APPROVED',
  }),
]

export const MOCK_TASK_HISTORY: TaskHistoryEntry[] = [
  {
    id: 'h-1',
    taskId: 't-2',
    userId: 'u-pm',
    userName: 'Bilal Ahmed',
    action: 'APPROVED',
    oldValues: { status: 'SUGGESTED' },
    newValues: { status: 'APPROVED', ownerId: 'u-pm' },
    at: '2026-11-24T06:30:00Z',
  },
  {
    id: 'h-2',
    taskId: 't-3',
    userId: 'u-pm',
    userName: 'Bilal Ahmed',
    action: 'APPROVED',
    oldValues: { status: 'SUGGESTED' },
    newValues: { status: 'APPROVED', ownerId: 'u-emp' },
    at: '2026-11-24T06:31:00Z',
  },
  {
    id: 'h-3',
    taskId: 't-3',
    userId: 'u-emp',
    userName: 'Hamza Raza',
    action: 'STATUS_CHANGED',
    oldValues: { status: 'APPROVED' },
    newValues: { status: 'IN_PROGRESS' },
    at: '2026-11-25T04:10:00Z',
  },
]

function audit(
  id: string,
  actorId: string | null,
  actorName: string | null,
  action: string,
  objectType: string,
  objectLabel: string,
  createdAt: string,
): AuditEvent {
  return { id, actorId, actorName, action, objectType, objectId: null, objectLabel, createdAt }
}

/** Newest first, like the real audit log. Action names follow the wireframes. */
export const MOCK_AUDIT_EVENTS: AuditEvent[] = [
  audit(
    'a-9',
    'u-admin',
    'Sana Malik',
    'settings_changed',
    'organization',
    'Retention',
    '2026-11-29T05:21:00Z',
  ),
  audit('a-8', 'u-hr', 'Fatima Noor', 'login_succeeded', 'user', '-', '2026-11-29T04:58:00Z'),
  audit(
    'a-7',
    'u-ceo',
    'Ayesha Khan',
    'recording_uploaded',
    'meeting',
    'Vendor call: cloud hosting quote',
    '2026-11-28T12:01:00Z',
  ),
  audit(
    'a-6',
    'u-admin',
    'Sana Malik',
    'user_invited',
    'user',
    'Areeba Shah',
    '2026-11-27T05:00:00Z',
  ),
  audit('a-5', null, null, 'login_failed', 'user', 'omar@omis.test', '2026-11-26T03:03:00Z'),
  audit(
    'a-4',
    'u-mkt',
    'Usman Tariq',
    'task_approved',
    'task',
    'Design Ramzan website banners',
    '2026-11-25T09:10:00Z',
  ),
  audit(
    'a-3',
    'u-pm',
    'Bilal Ahmed',
    'task_rejected',
    'task',
    'Move CI to a new provider',
    '2026-11-24T07:02:00Z',
  ),
  audit(
    'a-2',
    'u-admin',
    'Sana Malik',
    'user_deactivated',
    'user',
    'Omar Farooq',
    '2026-11-20T11:30:00Z',
  ),
  audit(
    'a-1',
    'u-admin',
    'Sana Malik',
    'role_changed',
    'user',
    'Usman Tariq',
    '2026-09-02T05:00:00Z',
  ),
]

function note(
  id: string,
  userId: string,
  type: Notification['type'],
  message: string,
  meetingId: string | null,
  createdAt: string,
): Notification & { userId: string } {
  return { id, userId, type, message, meetingId, readAt: null, createdAt }
}

/** In-app notifications with generic text only (FR-NT-04). */
export const MOCK_NOTIFICATIONS: (Notification & { userId: string })[] = [
  note(
    'n-1',
    'u-emp',
    'TASK_APPROVED',
    'A task was assigned to you.',
    'm-3',
    '2026-11-25T09:10:00Z',
  ),
  note(
    'n-2',
    'u-emp',
    'MEETING_SCHEDULED',
    'You were invited to a meeting.',
    'm-5',
    '2026-11-27T11:30:00Z',
  ),
  note(
    'n-3',
    'u-pm',
    'REVIEW_WAITING',
    'Tasks are waiting for your review.',
    'm-1',
    '2026-11-24T06:20:00Z',
  ),
  note(
    'n-4',
    'u-ceo',
    'PROCESSING_FINISHED',
    'A recording has finished processing.',
    'm-1',
    '2026-11-24T06:20:00Z',
  ),
  note(
    'n-5',
    'u-mkt',
    'REVIEW_WAITING',
    'Tasks are waiting for your review.',
    'm-3',
    '2026-11-25T08:05:00Z',
  ),
]

export const MOCK_SETTINGS: OrgSettings = {
  organizationName: 'Nexora Technologies',
  retentionDays: 30,
  defaultLanguage: 'mixed',
  timeZone: 'Asia/Karachi',
  consentText:
    'Your audio is recorded and transcribed after the meeting, on an external cloud computing service for now. By continuing you agree to be recorded.',
}
