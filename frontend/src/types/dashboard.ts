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

export interface DecisionItem {
  id: Id
  statement: string
  meetingId: Id
  meetingTitle: string
  /** When the meeting took place. */
  date: ISODate
}

export interface RiskItem {
  id: Id
  description: string
  raisedBy: string | null
  meetingId: Id
  meetingTitle: string
}

/** Aggregate only, by department; never an individual (BR-08, NFR-SAF-04). */
export interface DepartmentParticipation {
  department: string
  meetingsHeld: number
  averageParticipants: number
  /** Share of invited participants identified as speaking, 0 to 1. */
  speakingShare: number
}

/**
 * Every dashboard widget and its data. Each widget loads on its own with
 * GET /dashboard?widget=<name> (FR-DB-07); a role may ask only for its own
 * widgets.
 */
export interface DashboardWidgets {
  // CEO
  /** Ended meetings of the period with their summaries, newest first. */
  latestMeetings: (MeetingSummary & { summary: string | null })[]
  /** Decisions across the organization; `from`/`to` filter by meeting date. */
  decisions: DecisionItem[]
  openRisks: RiskItem[]
  tasksByStatus: TasksByStatus
  /** Tasks still Suggested more than seven days after creation (FR-TM-14). */
  reviewOverdue: number
  // Project Manager
  /** Suggested tasks the user may review (links to SC-09). */
  reviewQueueCount: number
  /** Open tasks: the PM's meetings, or the employee's own; by due date. */
  openTasks: TaskSummary[]
  /** Open tasks whose due date has passed. */
  overdueTasks: TaskSummary[]
  openTasksPerAssignee: { user: UserRef; count: number }[]
  /** Ended meetings of the period the user may see (the employee: attended). */
  recentMeetings: MeetingSummary[]
  // Employee
  /** Scheduled and live meetings the user is invited to, soonest first. */
  upcomingMeetings: MeetingSummary[]
  // HR and Marketing
  ownMeetings: MeetingSummary[]
  ownMeetingTasks: TaskSummary[]
  participationByDepartment: DepartmentParticipation[]
  /** Open tasks assigned to members of the user's department. */
  departmentOpenTasks: (TaskSummary & { owner: UserRef })[]
}

export type DashboardWidgetName = keyof DashboardWidgets

/** The widgets of each role, in page order (SRS Table 17). */
export const DASHBOARD_WIDGETS = {
  CEO: ['reviewOverdue', 'tasksByStatus', 'latestMeetings', 'decisions', 'openRisks'],
  PROJECT_MANAGER: [
    'reviewQueueCount',
    'openTasks',
    'overdueTasks',
    'openTasksPerAssignee',
    'recentMeetings',
  ],
  EMPLOYEE: ['openTasks', 'overdueTasks', 'upcomingMeetings', 'recentMeetings'],
  HR_MANAGER: ['participationByDepartment', 'ownMeetings', 'ownMeetingTasks'],
  MARKETING_MANAGER: ['ownMeetings', 'ownMeetingTasks', 'departmentOpenTasks'],
} as const satisfies Record<DashboardKind, readonly DashboardWidgetName[]>

/** The roles with a dashboard. The platform Super Admin has none. */
export type DashboardKind =
  'CEO' | 'PROJECT_MANAGER' | 'EMPLOYEE' | 'HR_MANAGER' | 'MARKETING_MANAGER'

type DashboardOf<K extends DashboardKind> = { kind: K } & Pick<
  DashboardWidgets,
  (typeof DASHBOARD_WIDGETS)[K][number]
>

export type CeoDashboard = DashboardOf<'CEO'>
export type PmDashboard = DashboardOf<'PROJECT_MANAGER'>
export type EmployeeDashboard = DashboardOf<'EMPLOYEE'>
export type HrDashboard = DashboardOf<'HR_MANAGER'>
export type MarketingDashboard = DashboardOf<'MARKETING_MANAGER'>

/** GET /dashboard without `widget`: every widget of the caller's role. */
export type Dashboard =
  CeoDashboard | PmDashboard | EmployeeDashboard | HrDashboard | MarketingDashboard

/** GET /dashboard?widget=<name>: the role and that one widget. */
export type DashboardPart = { kind: DashboardKind } & Partial<DashboardWidgets>

export interface DashboardQuery {
  /** Limit time-based widgets to the last 7, 30 or 90 days (FR-DB-11). */
  days?: 7 | 30 | 90
  /** Ask for one widget only, so each widget loads on its own (FR-DB-07). */
  widget?: DashboardWidgetName
  /** Decisions widget: meetings from this moment (inclusive). */
  from?: ISODate
  /** Decisions widget: meetings before this moment (exclusive). */
  to?: ISODate
}
