import type { AuditEvent } from './admin'
import type { Role } from './auth'
import type { DateOnly, Id, ISODate, UserRef } from './common'
import type { MeetingStatus, ProcessingStatus } from './meetings'
import type { TaskStatus } from './tasks'

/*
  GET /dashboard (EP-35) returns the dashboard of the caller's role
  (SRS Table 17). `kind` says which one it is. Every widget contains only
  what the user may see (FR-DB-05).
*/

export interface MeetingSummary {
  id: Id
  title: string
  scheduledStart: ISODate
  status: MeetingStatus
  processingStatus: ProcessingStatus | null
}

export interface TaskSummary {
  id: Id
  title: string
  meetingId: Id
  meetingTitle: string
  status: TaskStatus
  dueDate: DateOnly | null
  /** Due date passed and not completed (FR-TM-15). */
  overdue: boolean
}

export type TasksByStatus = Record<TaskStatus, number>

export interface CeoDashboard {
  kind: 'CEO'
  latestMeetings: (MeetingSummary & { summary: string | null })[]
  decisions: { id: Id; statement: string; meetingId: Id; meetingTitle: string; date: ISODate }[]
  openRisks: {
    id: Id
    description: string
    raisedBy: string | null
    meetingId: Id
    meetingTitle: string
  }[]
  tasksByStatus: TasksByStatus
  /** Suggested for more than seven days (FR-TM-14). */
  reviewOverdue: number
}

export interface PmDashboard {
  kind: 'PROJECT_MANAGER'
  reviewQueueCount: number
  openTasks: TaskSummary[]
  overdueCount: number
  openTasksPerAssignee: { user: UserRef; count: number }[]
  recentMeetings: MeetingSummary[]
}

export interface EmployeeDashboard {
  kind: 'EMPLOYEE'
  openTasks: TaskSummary[]
  overdueCount: number
  upcomingMeetings: MeetingSummary[]
  recentMeetings: MeetingSummary[]
}

/** Aggregate only, by department; never an individual (BR-08, NFR-SAF-04). */
export interface DepartmentParticipation {
  department: string
  meetingsHeld: number
  averageParticipants: number
  /** Share of invited participants identified as speaking, 0 to 1. */
  speakingShare: number
}

export interface HrDashboard {
  kind: 'HR_MANAGER'
  ownMeetings: MeetingSummary[]
  ownMeetingTasks: TaskSummary[]
  participationByDepartment: DepartmentParticipation[]
}

export interface MarketingDashboard {
  kind: 'MARKETING_MANAGER'
  ownMeetings: MeetingSummary[]
  ownMeetingTasks: TaskSummary[]
  /** Open tasks assigned to members of the user's department. */
  departmentOpenTasks: (TaskSummary & { owner: UserRef })[]
}

/** System status only, no meeting content (BR-07). */
export interface SuperAdminDashboard {
  kind: 'SUPER_ADMIN'
  usersByRole: Record<Role, number>
  processingQueue: Partial<Record<ProcessingStatus, number>>
  storageUsedBytes: number
  recentAuditEvents: AuditEvent[]
}

export type Dashboard =
  | CeoDashboard
  | PmDashboard
  | EmployeeDashboard
  | HrDashboard
  | MarketingDashboard
  | SuperAdminDashboard

/** Limit time-based widgets to the last 7, 30 or 90 days (FR-DB-11). */
export interface DashboardQuery {
  days?: 7 | 30 | 90
}
