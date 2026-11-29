import type {
  DashboardByKind,
  DashboardKind,
  Meeting,
  MeetingSummary,
  Participant,
  Role,
  Task,
  TaskStatus,
  TaskSummary,
  User,
} from '../types'

/** Fixed "now" so dashboard numbers are the same on every run. */
export const MOCK_NOW = '2026-11-29T12:00:00+05:00'

export const DASHBOARD_KIND_BY_ROLE: Partial<Record<Role, DashboardKind>> = {
  CEO: 'ceo',
  PROJECT_MANAGER: 'pm',
  EMPLOYEE: 'employee',
  HR_MANAGER: 'hr',
  MARKETING_MANAGER: 'marketing',
}

interface DashboardData {
  user: User
  users: User[]
  meetings: Meeting[]
  tasks: Task[]
  participants: Record<string, Participant[]>
}

const time = (iso: string) => new Date(iso).getTime()
const now = time(MOCK_NOW)
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

function meetingSummary({ id, title, scheduledStart, status }: Meeting): MeetingSummary {
  return { id, title, scheduledStart, status }
}

function taskSummary({ id, title, status, dueDate }: Task): TaskSummary {
  return { id, title, status, dueDate }
}

const isOpen = (task: Task) => task.status === 'APPROVED' || task.status === 'IN_PROGRESS'
const isOverdue = (task: Task) => isOpen(task) && !!task.dueDate && time(task.dueDate) < now

function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts = { SUGGESTED: 0, APPROVED: 0, REJECTED: 0, IN_PROGRESS: 0, COMPLETED: 0 }
  for (const task of tasks) counts[task.status] += 1
  return counts
}

function upcoming(meetings: Meeting[]) {
  return meetings
    .filter((m) => m.status === 'SCHEDULED' || m.status === 'LIVE')
    .sort((a, b) => time(a.scheduledStart) - time(b.scheduledStart))
    .map(meetingSummary)
}

/** Builds the dashboard for one role from the current mock data. */
export function buildDashboard(
  kind: DashboardKind,
  data: DashboardData,
): DashboardByKind[DashboardKind] {
  const { user, users, meetings, tasks, participants } = data
  const myMeetings = meetings.filter(
    (m) => m.organizerId === user.id || m.participantIds.includes(user.id),
  )
  const myOpenTasks = tasks.filter((t) => t.ownerId === user.id && isOpen(t))
  const thisMonth = (iso: string) => iso.slice(0, 7) === MOCK_NOW.slice(0, 7)

  switch (kind) {
    case 'ceo':
      return {
        meetingsThisMonth: meetings.filter((m) => thisMonth(m.scheduledStart)).length,
        pendingReview: tasks.filter((t) => t.status === 'SUGGESTED').length,
        overdueTasks: tasks.filter(isOverdue).length,
        tasksByStatus: countByStatus(tasks),
        recentMeetings: meetings
          .filter((m) => time(m.scheduledStart) <= now)
          .sort((a, b) => time(b.scheduledStart) - time(a.scheduledStart))
          .slice(0, 5)
          .map(meetingSummary),
      }

    case 'pm': {
      const organized = meetings.filter((m) => m.organizerId === user.id)
      const ids = new Set(organized.map((m) => m.id))
      const teamTasks = tasks.filter((t) => ids.has(t.meetingId))
      return {
        pendingReview: teamTasks.filter((t) => t.status === 'SUGGESTED').length,
        overdueTasks: teamTasks.filter(isOverdue).length,
        tasksByStatus: countByStatus(teamTasks),
        upcomingMeetings: upcoming(myMeetings),
        awaitingSpeakerMapping: meetings
          .filter((m) => m.status === 'AWAITING_SPEAKER_MAPPING')
          .map(meetingSummary),
      }
    }

    case 'employee':
      return {
        dueThisWeek: myOpenTasks.filter(
          (t) => !!t.dueDate && time(t.dueDate) >= now && time(t.dueDate) < now + WEEK_MS,
        ).length,
        myOpenTasks: myOpenTasks.map(taskSummary),
        upcomingMeetings: upcoming(myMeetings),
      }

    case 'marketing':
      return {
        completedTasksThisMonth: tasks.filter(
          (t) => t.ownerId === user.id && t.status === 'COMPLETED' && thisMonth(t.createdAt),
        ).length,
        myOpenTasks: myOpenTasks.map(taskSummary),
        upcomingMeetings: upcoming(myMeetings),
      }

    case 'hr': {
      // Counts only: no titles, transcripts or tasks leave this function.
      const held = meetings.filter((m) => participants[m.id])
      const byUser = users
        .filter((u) => u.role !== 'SUPER_ADMIN')
        .map((u) => {
          const invited = held.filter((m) => m.participantIds.includes(u.id))
          const attended = invited.filter((m) =>
            participants[m.id].some((p) => p.userId === u.id && p.joinedAt),
          )
          return {
            userId: u.id,
            name: u.name,
            meetingsInvited: invited.length,
            meetingsAttended: attended.length,
          }
        })
      const invitedTotal = byUser.reduce((sum, u) => sum + u.meetingsInvited, 0)
      const attendedTotal = byUser.reduce((sum, u) => sum + u.meetingsAttended, 0)
      return {
        periodStart: '2026-11-01T00:00:00+05:00',
        periodEnd: MOCK_NOW,
        totalMeetings: held.length,
        averageAttendanceRate: invitedTotal ? attendedTotal / invitedTotal : 0,
        byUser,
      }
    }
  }
}
