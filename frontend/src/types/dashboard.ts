import type { Id, ISODate } from './common'
import type { MeetingStatus } from './meetings'
import type { TaskStatus } from './tasks'

/** Path value of GET /dashboards/{role}. Super Admin has no dashboard. */
export type DashboardKind = 'ceo' | 'pm' | 'employee' | 'hr' | 'marketing'

export interface MeetingSummary {
  id: Id
  title: string
  scheduledStart: ISODate
  status: MeetingStatus
}

export interface TaskSummary {
  id: Id
  title: string
  status: TaskStatus
  dueDate: ISODate | null
}

export interface CeoDashboard {
  meetingsThisMonth: number
  pendingReview: number
  overdueTasks: number
  tasksByStatus: Record<TaskStatus, number>
  recentMeetings: MeetingSummary[]
}

export interface PmDashboard {
  pendingReview: number
  overdueTasks: number
  tasksByStatus: Record<TaskStatus, number>
  upcomingMeetings: MeetingSummary[]
  awaitingSpeakerMapping: MeetingSummary[]
}

export interface EmployeeDashboard {
  dueThisWeek: number
  myOpenTasks: TaskSummary[]
  upcomingMeetings: MeetingSummary[]
}

export interface MarketingDashboard {
  completedTasksThisMonth: number
  myOpenTasks: TaskSummary[]
  upcomingMeetings: MeetingSummary[]
}

/** One user's attendance numbers. Counts only, no meeting content. */
export interface UserParticipation {
  userId: Id
  name: string
  meetingsInvited: number
  meetingsAttended: number
}

/** HR view: aggregate participation only, never titles, transcripts or tasks. */
export interface HrParticipationSummary {
  periodStart: ISODate
  periodEnd: ISODate
  totalMeetings: number
  /** Attended / invited over all users, between 0 and 1. */
  averageAttendanceRate: number
  byUser: UserParticipation[]
}

/** Response type of GET /dashboards/{role} for each value of {role}. */
export interface DashboardByKind {
  ceo: CeoDashboard
  pm: PmDashboard
  employee: EmployeeDashboard
  hr: HrParticipationSummary
  marketing: MarketingDashboard
}
