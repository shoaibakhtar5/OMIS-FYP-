import type { ComponentType } from 'react'
import AuditLogPage from '../pages/admin/AuditLogPage'
import DashboardPage from '../pages/dashboard/DashboardPage'
import DeviceCheckPage from '../pages/meetings/DeviceCheckPage'
import LiveRoomPage from '../pages/live/LiveRoomPage'
import MeetingsPage from '../pages/meetings/MeetingsPage'
import ScheduleMeetingPage from '../pages/meetings/ScheduleMeetingPage'
import UploadRecordingPage from '../pages/meetings/UploadRecordingPage'
import NotificationsPage from '../pages/notifications/NotificationsPage'
import MeetingRecordPage from '../pages/record/MeetingRecordPage'
import SpeakerMappingPage from '../pages/record/SpeakerMappingPage'
import SearchPage from '../pages/search/SearchPage'
import MyTasksPage from '../pages/tasks/MyTasksPage'
import ReviewQueuePage from '../pages/tasks/ReviewQueuePage'
import OrgSettingsPage from '../pages/admin/OrgSettingsPage'
import UsersPage from '../pages/admin/UsersPage'
import ProfilePage from '../pages/profile/ProfilePage'
import { MANAGER_ROLES, MEETING_ROLES, ROLES, type Role } from '../types'

export interface AppRoute {
  path: string
  /** The finished screen. Routes without one show a placeholder page. */
  page?: ComponentType
  title: string
  /** What the screen will do. Shown on the placeholder page for now. */
  description: string
  /** Roles allowed to open the page. */
  roles: Role[]
  /** Work package that builds the real screen. */
  workPackage: string
}

/*
  Every signed-in screen from the wireframes, with who may open it.
  Each one renders a placeholder page until its work package builds it.
*/
export const APP_ROUTES: AppRoute[] = [
  {
    path: '/dashboard',
    page: DashboardPage,
    title: 'Dashboard',
    description:
      'Role-based overview (SRS Table 17): meetings, reviews, tasks and, for HR, aggregate participation.',
    roles: [...ROLES],
    workPackage: 'A-04',
  },
  {
    path: '/meetings',
    page: MeetingsPage,
    title: 'Meetings',
    description: 'List of scheduled, live and processed meetings with their status.',
    roles: MEETING_ROLES,
    workPackage: 'A-03',
  },
  {
    path: '/meetings/new',
    page: ScheduleMeetingPage,
    title: 'Schedule meeting',
    description: 'Form to schedule a live meeting and invite participants.',
    roles: MANAGER_ROLES,
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId/edit',
    page: ScheduleMeetingPage,
    title: 'Edit meeting',
    description: 'Change the details of a meeting you organize (UC-08).',
    roles: MANAGER_ROLES,
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId/upload',
    page: UploadRecordingPage,
    title: 'Upload a recording',
    description: 'Upload the recording of a meeting held elsewhere (UC-10).',
    roles: MANAGER_ROLES,
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId',
    page: MeetingRecordPage,
    title: 'Meeting record',
    description: 'Transcript, summary, decisions, risks and action items of one meeting.',
    roles: MEETING_ROLES,
    workPackage: 'A-04',
  },
  {
    path: '/meetings/:meetingId/speakers',
    page: SpeakerMappingPage,
    title: 'Speaker mapping',
    description: 'Match anonymous speaker labels to real users. Uploaded recordings only.',
    roles: MANAGER_ROLES,
    workPackage: 'A-04',
  },
  {
    path: '/meetings/:meetingId/join',
    page: DeviceCheckPage,
    title: 'Device check',
    description: 'Check microphone and speakers before joining a live meeting.',
    roles: MEETING_ROLES,
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId/live',
    page: LiveRoomPage,
    title: 'Live meeting',
    description: 'Participant list, mute state, active speaker and recording indicator.',
    roles: MEETING_ROLES,
    workPackage: 'A-05',
  },
  {
    path: '/tasks/review',
    page: ReviewQueuePage,
    title: 'Review queue',
    description:
      'Approve, edit, reassign or reject suggested tasks of the meetings you may review.',
    roles: MANAGER_ROLES,
    workPackage: 'A-04',
  },
  {
    path: '/tasks/mine',
    page: MyTasksPage,
    title: 'My tasks',
    description: 'Tasks assigned to you, with status updates.',
    roles: MEETING_ROLES,
    workPackage: 'A-04',
  },
  {
    path: '/search',
    page: SearchPage,
    title: 'Search',
    description:
      'Keyword search over meetings, decisions, risks, tasks and transcripts (Extended).',
    roles: MEETING_ROLES,
    workPackage: 'A-06',
  },
  {
    path: '/notifications',
    page: NotificationsPage,
    title: 'Notifications',
    description: 'Assigned tasks, meeting changes and pending reviews (Extended).',
    roles: [...ROLES],
    workPackage: 'A-06',
  },
  {
    path: '/admin/users',
    page: UsersPage,
    title: 'Users',
    description: 'Invite users, assign roles and deactivate accounts.',
    roles: ['SUPER_ADMIN'],
    workPackage: 'A-02',
  },
  {
    path: '/admin/settings',
    page: OrgSettingsPage,
    title: 'Organization settings',
    description: 'Retention, consent text, default language and the audit log.',
    roles: ['SUPER_ADMIN'],
    workPackage: 'A-02',
  },
  {
    path: '/admin/audit-log',
    page: AuditLogPage,
    title: 'Audit log',
    description: 'Record of sign-ins, role changes and other system actions.',
    roles: ['SUPER_ADMIN'],
    workPackage: 'A-02',
  },
  {
    path: '/profile',
    page: ProfilePage,
    title: 'Profile',
    description: 'Your name, department and password.',
    roles: [...ROLES],
    workPackage: 'A-02',
  },
]
