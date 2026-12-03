import type {
  Dashboard,
  DashboardQuery,
  Meeting,
  MeetingAnalysis,
  MeetingSummary,
  Recording,
  Task,
  TaskStatus,
  TaskSummary,
  TranscriptSegment,
  User,
} from '../types'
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

/** Soonest due date first; tasks without a due date last. */
const byDueDate = (a: Task, b: Task) =>
  (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31')

function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts = { SUGGESTED: 0, APPROVED: 0, REJECTED: 0, IN_PROGRESS: 0, COMPLETED: 0 }
  for (const t of tasks) counts[t.status] += 1
  return counts
}

/**
 * Builds the dashboard of the user's role (SRS Table 17) from the mock data.
 * Only records the user may see go in (FR-DB-05). `days` limits the
 * time-based widgets (meeting lists and decisions) to the last 7, 30 or 90
 * days (FR-DB-11); `from`/`to` filter the CEO's decisions by meeting date.
 */
export function buildDashboard(
  user: User,
  data: DashboardData,
  query: DashboardQuery = {},
): Dashboard {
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
  const since = now - (query.days ?? 30) * DAY_MS
  const inPeriod = (m: MeetingRecord) => time(m.scheduledStart) >= since
  const byDate = (a: MeetingRecord, b: MeetingRecord) =>
    b.scheduledStart.localeCompare(a.scheduledStart)
  const visible = data.meetings.filter(data.canView).sort(byDate)
  const ended = visible.filter((m) => m.status === 'ENDED' && inPeriod(m))
  const upcoming = visible
    .filter((m) => m.status === 'SCHEDULED' || m.status === 'IN_PROGRESS')
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
    .map(summary)
  const ownTasks = data.tasks.filter((t) => t.ownerId === user.id && isOpen(t)).sort(byDueDate)
  const organized = visible.filter((m) => m.organizerId === user.id)
  const organizedIds = new Set(organized.map((m) => m.id))
  const organizedTasks = data.tasks.filter(
    (t) => organizedIds.has(t.meetingId) && t.status !== 'SUGGESTED' && t.status !== 'REJECTED',
  )

  switch (user.role) {
    case 'CEO': {
      const from = query.from ? time(query.from) : since
      const to = query.to ? time(query.to) : Infinity
      const decided = visible.filter(
        (m) =>
          m.status === 'ENDED' && time(m.scheduledStart) >= from && time(m.scheduledStart) < to,
      )
      return {
        kind: 'CEO',
        latestMeetings: ended.slice(0, 5).map((m) => ({
          ...summary(m),
          summary: data.analyses[m.id]?.summary ?? null,
        })),
        decisions: decided.flatMap((m) =>
          (data.analyses[m.id]?.decisions ?? []).map((d) => ({
            id: d.id,
            statement: d.statement,
            meetingId: m.id,
            meetingTitle: m.title,
            date: m.scheduledStart,
          })),
        ),
        // Open risks are not limited to the period: a risk stays open until handled.
        openRisks: visible
          .filter((m) => m.status === 'ENDED')
          .flatMap((m) =>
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
      // Tasks of the meetings the PM takes part in (organizer or invited).
      const participated = new Set(visible.map((m) => m.id))
      const teamOpen = data.tasks
        .filter((t) => participated.has(t.meetingId) && isOpen(t))
        .sort(byDueDate)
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
        overdueTasks: teamOpen.filter(isOverdue).map(taskSummary),
        openTasksPerAssignee: [...perAssignee.entries()]
          .map(([id, count]) => ({
            user: { id, name: data.users.find((u) => u.id === id)?.name ?? id },
            count,
          }))
          .sort((a, b) => b.count - a.count),
        recentMeetings: ended.slice(0, 5).map(summary),
      }
    }

    case 'EMPLOYEE': {
      // Attended: joined the live room, or took part in an uploaded meeting.
      const attended = (m: MeetingRecord) => {
        const live = data.recordings.some((r) => r.meetingId === m.id && r.source === 'LIVE')
        return live
          ? data.attendance.some(
              (a) => a.meetingId === m.id && a.userId === user.id && a.firstJoinedAt,
            )
          : m.participantIds.includes(user.id)
      }
      return {
        kind: 'EMPLOYEE',
        openTasks: ownTasks.map(taskSummary),
        overdueTasks: ownTasks.filter(isOverdue).map(taskSummary),
        upcomingMeetings: upcoming,
        recentMeetings: ended.filter(attended).slice(0, 5).map(summary),
      }
    }

    case 'HR_MANAGER': {
      // Aggregate by department, never individuals (BR-08).
      const held = data.meetings.filter(
        (m) =>
          m.status === 'ENDED' &&
          inPeriod(m) &&
          data.recordings.some((r) => r.meetingId === m.id && r.source === 'LIVE'),
      )
      const departments = [...new Set(data.users.map((u) => u.department ?? 'No department'))]
      return {
        kind: 'HR_MANAGER',
        ownMeetings: organized.filter(inPeriod).map(summary),
        ownMeetingTasks: organizedTasks.sort(byDueDate).map(taskSummary),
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
        ownMeetings: organized.filter(inPeriod).map(summary),
        ownMeetingTasks: organizedTasks.sort(byDueDate).map(taskSummary),
        departmentOpenTasks: data.tasks
          .filter((t) => isOpen(t) && t.ownerId && colleagues.has(t.ownerId))
          .sort(byDueDate)
          .map((t) => ({ ...taskSummary(t), owner: { id: t.ownerId!, name: t.ownerName ?? '' } })),
      }
    }

    // The platform's Super Admin works outside organizations and has no
    // dashboard; the endpoint refuses the role before this is reached.
    case 'SUPER_ADMIN':
      throw new Error('The Super Admin has no dashboard')
  }
}
