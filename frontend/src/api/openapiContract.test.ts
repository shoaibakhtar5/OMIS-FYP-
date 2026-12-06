/*
  Contract test: every endpoint of the mock backend against backend/openapi.yaml.

  Each case calls one endpoint through callEndpoint, so its input and answer
  are typed by ENDPOINTS (the TypeScript side: tsc fails the build when a case
  sends the wrong request type). The answer is then checked at run time with
  ajv against the response schema of the same operation in openapi.yaml.
  Objects may not carry fields the schema does not name, so a field the mock
  invents, or the YAML forgets, fails the test.
*/
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv2019 from 'ajv/dist/2019'
import type { ValidateFunction } from 'ajv'
import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { mockSettings, resetMockData } from '../mocks/handlers'
import { MOCK_ORG_ID } from '../mocks/users'
import { login, logout } from './auth'
import { callEndpoint } from './client'
import { ENDPOINTS, type EndpointName } from './endpoints'
import { getRefreshToken } from './tokens'

type Schema = Record<string, unknown>
interface Operation {
  operationId?: string
  responses: Record<string, { content?: Record<string, { schema: Schema }> }>
}

// Read from disk (tests run in frontend/): Vite does not serve files outside the frontend.
const openapiText = readFileSync(resolve(process.cwd(), '../backend/openapi.yaml'), 'utf-8')
const spec = parse(openapiText) as {
  paths: Record<string, Record<string, Operation>>
  components: { schemas: Schema }
}

/** Components that other schemas extend with allOf, e.g. Page in Paginated<User>. */
const BASES = new Set(
  [...JSON.stringify(spec).matchAll(/"allOf":\[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/#\/components\/schemas\/(\w+)/g)].map((r) => r[1]),
  ),
)

/**
 * Prepares a schema from the YAML for ajv:
 * - refs point into the "openapi" document added below;
 * - an object may not carry fields its schema does not name. Bases are left
 *   open, because the schema that extends them adds fields; the extending
 *   schema checks the fields of both (unevaluatedProperties).
 * - OpenAPI 3.0 `nullable` next to a $ref or allOf becomes "this or null".
 */
function strict(node: unknown, isBase = false): unknown {
  if (!node || typeof node !== 'object') return node
  const out: Schema = {}
  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref') out[key] = String(value).replace(/^#/, 'openapi#')
    else if (key === 'allOf') out[key] = (value as unknown[]).map((part) => strict(part, true))
    else if (Array.isArray(value)) out[key] = value.map((item) => strict(item))
    else out[key] = strict(value)
  }
  const closed = 'additionalProperties' in out || 'unevaluatedProperties' in out
  if ((out.properties || out.allOf) && !closed && !isBase) out.unevaluatedProperties = false
  if (out.nullable && !out.type) {
    delete out.nullable
    return { anyOf: [out, { type: 'null' }] }
  }
  return out
}

const components = Object.fromEntries(
  Object.entries(spec.components.schemas).map(([name, schema]) => [
    name,
    strict(schema, BASES.has(name)),
  ]),
)

// strict: false lets ajv skip OpenAPI-only words such as `example` and `x-roles`.
// The 2019-09 draft is needed for unevaluatedProperties.
const ajv = new Ajv2019({ strict: false, allErrors: true, validateFormats: false, verbose: true })
ajv.addSchema({ components: { schemas: components } }, 'openapi')

/** The success answer of an operation: the schema, or null for "no content". */
function successSchema(name: EndpointName): ValidateFunction | null {
  const { method, path } = ENDPOINTS[name]
  const operation = spec.paths[path]?.[method.toLowerCase()]
  if (!operation) throw new Error(`${method} ${path} is not in openapi.yaml`)
  const [, response] = Object.entries(operation.responses).find(([code]) => code.startsWith('2'))!
  const schema = response.content?.['application/json']?.schema
  return schema ? ajv.compile(strict(schema) as Schema) : null
}

const HOUR = 60 * 60_000
const later = () => new Date(Date.now() + 24 * HOUR).toISOString()
const earlier = () => new Date(Date.now() - 24 * HOUR).toISOString()

/** One sample call per endpoint, made as the user named first (or nobody). */
const CASES: Record<EndpointName, [string | null, () => Promise<unknown>]> = {
  requestOrganizationAccess: [
    null,
    () =>
      callEndpoint(ENDPOINTS.requestOrganizationAccess, {
        input: {
          organizationName: 'Indus Traders',
          contactName: 'Ali Khan',
          contactEmail: 'ali@indus.example.com',
        },
      }),
  ],
  login: [
    null,
    () =>
      callEndpoint(ENDPOINTS.login, { input: { email: 'pm@omis.test', password: 'password1' } }),
  ],
  refresh: [
    null,
    async () => {
      const tokens = await callEndpoint(ENDPOINTS.login, {
        input: { email: 'pm@omis.test', password: 'password1' },
      })
      return callEndpoint(ENDPOINTS.refresh, { input: { refreshToken: tokens.refreshToken } })
    },
  ],
  logout: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.logout, { input: { refreshToken: getRefreshToken() ?? '' } }),
  ],
  requestPasswordReset: [
    null,
    () => callEndpoint(ENDPOINTS.requestPasswordReset, { input: { email: 'pm@omis.test' } }),
  ],
  confirmPasswordReset: [
    'ceo@omis.test',
    async () => {
      const link = await callEndpoint(ENDPOINTS.issuePasswordLink, { params: { id: 'u-emp' } })
      const token = new URL(link.link ?? '', 'http://x').searchParams.get('token') ?? ''
      await logout()
      return callEndpoint(ENDPOINTS.confirmPasswordReset, {
        input: { token, password: 'a-new-password-9' },
      })
    },
  ],
  listUsers: ['ceo@omis.test', () => callEndpoint(ENDPOINTS.listUsers, { input: { page: 1 } })],
  createUser: [
    'ceo@omis.test',
    () =>
      callEndpoint(ENDPOINTS.createUser, {
        input: { name: 'Sara Iqbal', email: 'sara@omis.test', role: 'EMPLOYEE' },
      }),
  ],
  updateUser: [
    'ceo@omis.test',
    () =>
      callEndpoint(ENDPOINTS.updateUser, { params: { id: 'u-emp' }, input: { department: 'QA' } }),
  ],
  issuePasswordLink: [
    'ceo@omis.test',
    () => callEndpoint(ENDPOINTS.issuePasswordLink, { params: { id: 'u-emp' } }),
  ],
  userDirectory: ['pm@omis.test', () => callEndpoint(ENDPOINTS.userDirectory)],
  getProfile: ['pm@omis.test', () => callEndpoint(ENDPOINTS.getProfile)],
  updateProfile: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.updateProfile, { input: { department: 'Platform' } }),
  ],
  getSettings: ['ceo@omis.test', () => callEndpoint(ENDPOINTS.getSettings)],
  updateSettings: [
    'ceo@omis.test',
    async () =>
      callEndpoint(ENDPOINTS.updateSettings, { input: await callEndpoint(ENDPOINTS.getSettings) }),
  ],
  listAuditEvents: [
    'ceo@omis.test',
    () => callEndpoint(ENDPOINTS.listAuditEvents, { input: { page: 1 } }),
  ],
  scheduleMeeting: [
    'pm@omis.test',
    () =>
      callEndpoint(ENDPOINTS.scheduleMeeting, {
        input: {
          title: 'Release review',
          scheduledStart: later(),
          expectedMinutes: 30,
          language: 'en',
          participantIds: ['u-pm', 'u-emp'],
        },
      }),
  ],
  listMeetings: ['pm@omis.test', () => callEndpoint(ENDPOINTS.listMeetings, { input: {} })],
  getMeeting: ['pm@omis.test', () => callEndpoint(ENDPOINTS.getMeeting, { params: { id: 'm-1' } })],
  updateMeeting: [
    'pm@omis.test',
    () =>
      callEndpoint(ENDPOINTS.updateMeeting, { params: { id: 'm-5' }, input: { title: 'Renamed' } }),
  ],
  cancelMeeting: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.cancelMeeting, { params: { id: 'm-5' } }),
  ],
  deleteMeeting: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.deleteMeeting, { params: { id: 'm-5' } }),
  ],
  createUpload: ['pm@omis.test', () => newUpload()],
  uploadChunk: [
    'pm@omis.test',
    async () => {
      const session = await newUpload()
      return callEndpoint(ENDPOINTS.uploadChunk, {
        params: { id: session.recordingId, n: '0' },
        input: new Blob(['abc']),
      })
    },
  ],
  completeUpload: ['pm@omis.test', () => uploadedRecording()],
  getRecordingStatus: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.getRecordingStatus, { params: { id: 'r-1' } }),
  ],
  // r-8 is the demo's failed upload, organized by the CEO.
  retryRecording: [
    'ceo@omis.test',
    () => callEndpoint(ENDPOINTS.retryRecording, { params: { id: 'r-8' } }),
  ],
  deleteRecordingFile: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.deleteRecordingFile, { params: { id: 'r-1' } }),
  ],
  getPlaybackUrl: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.getPlaybackUrl, { params: { id: 'r-1' } }),
  ],
  getTranscript: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.getTranscript, { params: { id: 'm-1' }, input: { page: 1 } }),
  ],
  listSpeakers: [
    'ceo@omis.test',
    () => callEndpoint(ENDPOINTS.listSpeakers, { params: { id: 'm-2' } }),
  ],
  saveSpeakerMapping: [
    'ceo@omis.test',
    async () => {
      const speakers = await callEndpoint(ENDPOINTS.listSpeakers, { params: { id: 'm-2' } })
      return callEndpoint(ENDPOINTS.saveSpeakerMapping, {
        params: { id: 'm-2' },
        input: { mappings: speakers.map((s) => ({ label: s.label, userId: null })) },
      })
    },
  ],
  getAnalysis: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.getAnalysis, { params: { id: 'm-1' } }),
  ],
  rerunAnalysis: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.rerunAnalysis, { params: { id: 'm-1' } }),
  ],
  listMeetingTasks: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.listMeetingTasks, { params: { id: 'm-1' } }),
  ],
  reviewQueue: ['pm@omis.test', () => callEndpoint(ENDPOINTS.reviewQueue)],
  editTask: [
    'pm@omis.test',
    async () =>
      callEndpoint(ENDPOINTS.editTask, {
        params: { id: await suggestedTask() },
        input: { title: 'Draft the spec' },
      }),
  ],
  approveTask: [
    'pm@omis.test',
    async () =>
      callEndpoint(ENDPOINTS.approveTask, { params: { id: await suggestedTask() }, input: {} }),
  ],
  approveTasksBatch: [
    'pm@omis.test',
    async () =>
      callEndpoint(ENDPOINTS.approveTasksBatch, { input: { taskIds: [await suggestedTask()] } }),
  ],
  rejectTask: [
    'pm@omis.test',
    async () =>
      callEndpoint(ENDPOINTS.rejectTask, {
        params: { id: await suggestedTask() },
        input: { reason: 'Not discussed.' },
      }),
  ],
  reassignTask: [
    'pm@omis.test',
    // t-2 is an approved task in m-1, which the PM organizes.
    () =>
      callEndpoint(ENDPOINTS.reassignTask, { params: { id: 't-2' }, input: { ownerId: 'u-emp' } }),
  ],
  addManualTask: [
    'pm@omis.test',
    () =>
      callEndpoint(ENDPOINTS.addManualTask, {
        params: { id: 'm-1' },
        input: { title: 'Book the room', ownerId: 'u-emp' },
      }),
  ],
  myTasks: ['employee@omis.test', () => callEndpoint(ENDPOINTS.myTasks, { input: {} })],
  updateTaskStatus: [
    'employee@omis.test',
    async () => {
      const mine = await callEndpoint(ENDPOINTS.myTasks, { input: {} })
      const task = mine.items.find((t) => t.status === 'APPROVED')!
      return callEndpoint(ENDPOINTS.updateTaskStatus, {
        params: { id: task.id },
        input: { status: 'IN_PROGRESS' },
      })
    },
  ],
  taskHistory: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.taskHistory, { params: { id: 't-1' } }),
  ],
  getDashboard: ['pm@omis.test', () => callEndpoint(ENDPOINTS.getDashboard, { input: {} })],
  search: ['pm@omis.test', () => callEndpoint(ENDPOINTS.search, { input: { q: 'wallet' } })],
  listNotifications: ['pm@omis.test', () => callEndpoint(ENDPOINTS.listNotifications)],
  markNotificationRead: [
    'pm@omis.test',
    async () => {
      const list = await callEndpoint(ENDPOINTS.listNotifications)
      return callEndpoint(ENDPOINTS.markNotificationRead, { params: { id: list.items[0].id } })
    },
  ],
  markAllNotificationsRead: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.markAllNotificationsRead),
  ],
  startMeeting: [
    'pm@omis.test',
    () =>
      callEndpoint(ENDPOINTS.startMeeting, {
        params: { id: 'm-5' },
        input: { noticeAcknowledged: true },
      }),
  ],
  issueJoinToken: [
    'employee@omis.test',
    () =>
      callEndpoint(ENDPOINTS.issueJoinToken, {
        params: { id: 'm-4' },
        input: { noticeAcknowledged: true },
      }),
  ],
  endMeeting: ['pm@omis.test', () => callEndpoint(ENDPOINTS.endMeeting, { params: { id: 'm-4' } })],
  getRoomState: [
    'pm@omis.test',
    () => callEndpoint(ENDPOINTS.getRoomState, { params: { id: 'm-4' } }),
  ],
  listOrganizations: [
    'admin@omis.test',
    () => callEndpoint(ENDPOINTS.listOrganizations, { input: {} }),
  ],
  approveOrganization: [
    'admin@omis.test',
    () => callEndpoint(ENDPOINTS.approveOrganization, { params: { id: 'org-req-1' } }),
  ],
  rejectOrganization: [
    'admin@omis.test',
    () =>
      callEndpoint(ENDPOINTS.rejectOrganization, {
        params: { id: 'org-req-1' },
        input: { reason: 'Not a business.' },
      }),
  ],
  suspendOrganization: [
    'admin@omis.test',
    () => callEndpoint(ENDPOINTS.suspendOrganization, { params: { id: MOCK_ORG_ID } }),
  ],
  reactivateOrganization: [
    'admin@omis.test',
    async () => {
      await callEndpoint(ENDPOINTS.suspendOrganization, { params: { id: MOCK_ORG_ID } })
      return callEndpoint(ENDPOINTS.reactivateOrganization, { params: { id: MOCK_ORG_ID } })
    },
  ],
  issueFirstAccountLink: [
    'admin@omis.test',
    async () => {
      await callEndpoint(ENDPOINTS.approveOrganization, { params: { id: 'org-req-1' } })
      return callEndpoint(ENDPOINTS.issueFirstAccountLink, { params: { id: 'org-req-1' } })
    },
  ],
  listPlatformAuditEvents: [
    'admin@omis.test',
    () => callEndpoint(ENDPOINTS.listPlatformAuditEvents, { input: { page: 1 } }),
  ],
}

function newUpload() {
  return callEndpoint(ENDPOINTS.createUpload, {
    input: {
      title: 'Supplier visit',
      heldAt: earlier(),
      language: 'en',
      participantIds: ['u-pm'],
      fileName: 'visit.mp3',
      sizeBytes: 3,
      format: 'mp3',
      consentConfirmed: true,
    },
  })
}

async function uploadedRecording() {
  const session = await newUpload()
  await callEndpoint(ENDPOINTS.uploadChunk, {
    params: { id: session.recordingId, n: '0' },
    input: new Blob(['abc']),
  })
  return callEndpoint(ENDPOINTS.completeUpload, { params: { id: session.recordingId } })
}

/** A suggested task in the PM's review queue. */
async function suggestedTask(): Promise<string> {
  const queue = await callEndpoint(ENDPOINTS.reviewQueue)
  return queue[0].id
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('mock backend against backend/openapi.yaml', () => {
  it('has a case for every endpoint', () => {
    expect(Object.keys(CASES).sort()).toEqual(Object.keys(ENDPOINTS).sort())
  })

  it('fails a field the contract does not name, and a missing required field', async () => {
    const validate = successSchema('getMeeting')!
    await login('pm@omis.test', 'password1')
    const meeting = await callEndpoint(ENDPOINTS.getMeeting, { params: { id: 'm-1' } })
    expect(validate(meeting)).toBe(true)
    expect(validate({ ...meeting, invented: true })).toBe(false)
    const withoutTitle: Partial<typeof meeting> = { ...meeting }
    delete withoutTitle.title
    expect(validate(withoutTitle)).toBe(false)
  })

  for (const [name, [as, run]] of Object.entries(CASES) as [
    EndpointName,
    [string | null, () => Promise<unknown>],
  ][]) {
    const { method, path, ep } = ENDPOINTS[name]
    it(`${ep} ${method} ${path} (${name})`, async () => {
      const validate = successSchema(name)
      if (as) await login(as, 'password1')
      const answer = await run()
      if (!validate) {
        expect(answer, 'openapi.yaml says no content').toBeUndefined()
        return
      }
      const errors = validate(answer) ? [] : (validate.errors ?? [])
      const problems = errors.map(
        (e) =>
          `${e.instancePath || '(root)'} ${e.message} ${JSON.stringify(e.params)} got ${JSON.stringify(e.data).slice(0, 80)}`,
      )
      expect(problems.join(' | ')).toBe('')
    })
  }
})
