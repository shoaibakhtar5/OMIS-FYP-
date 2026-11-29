import type {
  AuditEvent,
  Dashboard,
  Meeting,
  MeetingAnalysis,
  MeetingSummary,
  ProcessingStatus,
  Recording,
  Role,
  Task,
  TaskStatus,
  TaskSummary,
  TranscriptSegment,
  User,
} from '../types'
import { ROLES } from '../types'
import type { AttendanceRecord, MeetingRecord } from './records'

/** Fixed "today" of the demo, so dashboard numbers are the same on every run. */
export const MOCK_NOW = '2026-11-29T07:00:00Z'

const time = (iso: string) => new Date(iso).getTime()
const now = time(MOCK_NOW)
const DAY_MS = 24 * 60 * 60 * 1000

interface DashboardData {
  users: User[]
  meetings: MeetingRecord[]
  recordings: Recording[]
  tasks: Task[]
  analyses: Record<string, MeetingAnalysis>
  attendance: AttendanceRecord[]
  transcripts: Record<string, TranscriptSegment[]>
  audit: AuditEvent[]
  canView: (m: MeetingRecord) => boolean
  canReview: (m: MeetingRecord) => boolean
  meetingView: (m: MeetingRecord) => Meeting
}

const OPEN: TaskStatus[] = ['APPROVED', 'IN_PROGRESS']
const isOpen = (t: Task) => OPEN.includes(t.status)
const isOverdue = (t: Task) => isOpen(t) && !!t.dueDate && time(`${t.dueDate}T23:59:59Z`) < now

function taskSummary(t: Task): TaskSummary {
  return {
    id: t.id,
    title: t.title,
    meetingId: t.meetingId,
    meetingTitle: t.meetingTitle,
    status: t.status,
    dueDate: t.dueDate,
    overdue: isOverdue(t),
  }
}

function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts = { SUGGESTED: 0, APPROVED: 0, REJECTED: 0, IN_PROGRESS: 0, COMPLETED: 0 }
  for (const t of tasks) counts[t.status] += 1
  return counts
}

/** Builds the dashboard of the user's role (SRS Table 17) from the mock data. */
export function buildDashboard(user: User, data: DashboardData): Dashboard {
  const summary = (m: MeetingRecord): MeetingSummary => {
    const view = data.meetingView(m)
    return {
      id: m.id,
      title: m.title,
      scheduledStart: m.scheduledStart,
      status: m.status,
      processingStatus: view.recording?.status ?? null,
    }
  }
  const byDate = (a: MeetingRecord, b: MeetingRecord) =>
    b.scheduledStart.localeCompare(a.scheduledStart)
  const visible = data.meetings.filter(data.canView).sort(byDate)
  const upcoming = visible
    .filter((m) => m.status === 'SCHEDULED' || m.status === 'IN_PROGRESS')
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
    .map(summary)
  const recent = visible
    .filter((m) => m.status === 'ENDED')
    .slice(0, 5)
    .map(summary)
  const ownTasks = data.tasks.filter((t) => t.ownerId === user.id && isOpen(t))
  const organized = visible.filter((m) => m.organizerId === user.id)
  const organizedIds = new Set(organized.map((m) => m.id))
  const organizedTasks = data.tasks.filter(
    (t) => organizedIds.has(t.meetingId) && t.status !== 'SUGGESTED' && t.status !== 'REJECTED',
  )

  switch (user.role) {
    case 'CEO': {
      const ended = visible.filter((m) => m.status === 'ENDED')
      return {
        kind: 'CEO',
        latestMeetings: ended.slice(0, 5).map((m) => ({
          ...summary(m),
          summary: data.analyses[m.id]?.summary ?? null,
        })),
        decisions: ended.flatMap((m) =>
          (data.analyses[m.id]?.decisions ?? []).map((d) => ({
            id: d.id,
            statement: d.statement,
            meetingId: m.id,
            meetingTitle: m.title,
            date: m.scheduledStart,
          })),
        ),
        openRisks: ended.flatMap((m) =>
          (data.analyses[m.id]?.risks ?? []).map((r) => ({
            id: r.id,
            description: r.description,
            raisedBy: r.raisedBy,
            meetingId: m.id,
            meetingTitle: m.title,
          })),
        ),
        tasksByStatus: countByStatus(data.tasks),
        reviewOverdue: data.tasks.filter(
          (t) => t.status === 'SUGGESTED' && now - time(t.createdAt) > 7 * DAY_MS,
        ).length,
      }
    }

    case 'PROJECT_MANAGER': {
      const participated = new Set(visible.map((m) => m.id))
      const teamOpen = data.tasks.filter((t) => participated.has(t.meetingId) && isOpen(t))
      const perAssignee = new Map<string, number>()
      for (const t of teamOpen)
        if (t.ownerId) perAssignee.set(t.ownerId, (perAssignee.get(t.ownerId) ?? 0) + 1)
      return {
        kind: 'PROJECT_MANAGER',
        reviewQueueCount: data.tasks.filter((t) => {
          const m = data.meetings.find((x) => x.id === t.meetingId)
          return t.status === 'SUGGESTED' && !!m && data.canReview(m)
        }).length,
        openTasks: teamOpen.map(taskSummary),
        overdueCount: teamOpen.filter(isOverdue).length,
        openTasksPerAssignee: [...perAssignee.entries()]
          .map(([id, count]) => ({
            user: { id, name: data.users.find((u) => u.id === id)?.name ?? id },
            count,
          }))
          .sort((a, b) => b.count - a.count),
        recentMeetings: recent,
      }
    }

    case 'EMPLOYEE':
      return {
        kind: 'EMPLOYEE',
        openTasks: ownTasks.map(taskSummary),
        overdueCount: ownTasks.filter(isOverdue).length,
        upcomingMeetings: upcoming,
        recentMeetings: recent,
      }

    case 'HR_MANAGER': {
      // Aggregate by department, never individuals (BR-08).
      const held = data.meetings.filter(
        (m) =>
          m.status === 'ENDED' &&
          data.recordings.some((r) => r.meetingId === m.id && r.source === 'LIVE'),
      )
      const departments = [...new Set(data.users.map((u) => u.department ?? 'No department'))]
      return {
        kind: 'HR_MANAGER',
        ownMeetings: organized.map(summary),
        ownMeetingTasks: organizedTasks.map(taskSummary),
        participationByDepartment: departments
          .map((department) => {
            const members = data.users.filter(
              (u) => (u.department ?? 'No department') === department,
            )
            const ids = new Set(members.map((u) => u.id))
            const meetings = held.filter((m) => m.participantIds.some((p) => ids.has(p)))
            const invited = meetings.flatMap((m) =>
              m.participantIds.filter((p) => ids.has(p)).map((p) => [m.id, p]),
            )
            const speaking = invited.filter(([mid, uid]) =>
              (data.transcripts[mid] ?? []).some((s) => s.speakerUserId === uid),
            )
            const attendees = meetings.map(
              (m) =>
                data.attendance.filter(
                  (a) => a.meetingId === m.id && ids.has(a.userId) && a.firstJoinedAt,
                ).length,
            )
            return {
              department,
              meetingsHeld: meetings.length,
              averageParticipants: meetings.length
                ? Math.round((attendees.reduce((s, n) => s + n, 0) / meetings.length) * 10) / 10
                : 0,
              speakingShare: invited.length
                ? Math.round((speaking.length / invited.length) * 100) / 100
                : 0,
            }
          })
          .filter((d) => d.meetingsHeld > 0),
      }
    }

    case 'MARKETING_MANAGER': {
      const colleagues = new Set(
        data.users.filter((u) => u.department && u.department === user.department).map((u) => u.id),
      )
      return {
        kind: 'MARKETING_MANAGER',
        ownMeetings: organized.map(summary),
        ownMeetingTasks: organizedTasks.map(taskSummary),
        departmentOpenTasks: data.tasks
          .filter((t) => isOpen(t) && t.ownerId && colleagues.has(t.ownerId))
          .map((t) => ({ ...taskSummary(t), owner: { id: t.ownerId!, name: t.ownerName ?? '' } })),
      }
    }

    case 'SUPER_ADMIN': {
      // System status only; no meeting content (BR-07).
      const usersByRole = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>
      for (const u of data.users) usersByRole[u.role] += 1
      const queue: Partial<Record<ProcessingStatus, number>> = {}
      const orgMeetingIds = new Set(data.meetings.map((m) => m.id))
      for (const r of data.recordings.filter((x) => orgMeetingIds.has(x.meetingId))) {
        queue[r.status] = (queue[r.status] ?? 0) + 1
      }
      return {
        kind: 'SUPER_ADMIN',
        usersByRole,
        processingQueue: queue,
        storageUsedBytes: data.recordings
          .filter((r) => orgMeetingIds.has(r.meetingId) && !r.fileDeleted)
          .reduce((sum, r) => sum + (r.sizeBytes ?? (r.durationSeconds ?? 0) * 16_000), 0),
        recentAuditEvents: data.audit.slice(0, 5),
      }
    }
  }
}
