import type { ComponentType } from 'react'
import AuditLogPage from '../pages/admin/AuditLogPage'
import DashboardPage from '../pages/dashboard/DashboardPage'
import DeviceCheckPage from '../pages/meetings/DeviceCheckPage'
import LiveRoomPage from '../pages/live/LiveRoomPage'
import MeetingsPage from '../pages/meetings/MeetingsPage'
import ScheduleMeetingPage from '../pages/meetings/ScheduleMeetingPage'
import UploadRecordingPage from '../pages/meetings/UploadRecordingPage'
import OrganizationsPage from '../pages/platform/OrganizationsPage'
import PlatformAuditLogPage from '../pages/platform/PlatformAuditLogPage'
import NotificationsPage from '../pages/notifications/NotificationsPage'
import MeetingRecordPage from '../pages/record/MeetingRecordPage'
import SpeakerMappingPage from '../pages/record/SpeakerMappingPage'
import SearchPage from '../pages/search/SearchPage'
import MyTasksPage from '../pages/tasks/MyTasksPage'
import ReviewQueuePage from '../pages/tasks/ReviewQueuePage'
import OrgSettingsPage from '../pages/admin/OrgSettingsPage'
import UsersPage from '../pages/admin/UsersPage'
import ProfilePage from '../pages/profile/ProfilePage'
import type { Role } from '../types'
import { ROUTE_ACCESS, type AppPath } from './access'

export interface AppRoute {
  path: AppPath
  /** The finished screen. Routes without one show a placeholder page. */
  page?: ComponentType
  title: string
  /** What the screen will do. Shown on the placeholder page for now. */
  description: string
  /** Roles allowed to open the page, from the access table (access.ts). */
  roles: Role[]
  /** Send other roles to their home page instead of "No access". */
  otherRolesGoHome?: boolean
  /** Work package that builds the real screen. */
  workPackage: string
}

/*
  Every signed-in screen from the wireframes, with who may open it.
  Each one renders a placeholder page until its work package builds it.
*/
const SCREENS: Omit<AppRoute, 'roles'>[] = [
  {
    path: '/dashboard',
    page: DashboardPage,
    title: 'Dashboard',
    description:
      'Role-based overview (SRS Table 17): meetings, reviews, tasks and, for HR, aggregate participation.',
    // The platform Super Admin has no dashboard: they land on Organizations.
    otherRolesGoHome: true,
    workPackage: 'A-04',
  },
  {
    path: '/meetings',
    page: MeetingsPage,
    title: 'Meetings',
    description: 'List of scheduled, live and processed meetings with their status.',
    workPackage: 'A-03',
  },
  {
    path: '/meetings/new',
    page: ScheduleMeetingPage,
    title: 'Schedule meeting',
    description: 'Form to schedule a live meeting and invite participants.',
    workPackage: 'A-03',
  },
  {
    path: '/uploads/new',
    page: UploadRecordingPage,
    title: 'Upload recording',
    description:
      'Upload the recording of a meeting held outside OMIS; the app creates its record and analyses it (UC-10).',
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId/edit',
    page: ScheduleMeetingPage,
    title: 'Edit meeting',
    description: 'Change the details of a meeting you organize (UC-08).',
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId',
    page: MeetingRecordPage,
    title: 'Meeting record',
    description: 'Transcript, summary, decisions, risks and action items of one meeting.',
    workPackage: 'A-04',
  },
  {
    path: '/meetings/:meetingId/speakers',
    page: SpeakerMappingPage,
    title: 'Speaker mapping',
    description: 'Match anonymous speaker labels to real users. Uploaded recordings only.',
    workPackage: 'A-04',
  },
  {
    path: '/meetings/:meetingId/join',
    page: DeviceCheckPage,
    title: 'Device check',
    description: 'Check microphone and speakers before joining a live meeting.',
    workPackage: 'A-03',
  },
  {
    path: '/meetings/:meetingId/live',
    page: LiveRoomPage,
    title: 'Live meeting',
    description: 'Participant list, mute state, active speaker and recording indicator.',
    workPackage: 'A-05',
  },
  {
    path: '/tasks/review',
    page: ReviewQueuePage,
    title: 'Review queue',
    description:
      'Approve, edit, reassign or reject suggested tasks of the meetings you may review.',
    workPackage: 'A-04',
  },
  {
    path: '/tasks/mine',
    page: MyTasksPage,
    title: 'My tasks',
    description: 'Tasks assigned to you, with status updates.',
    workPackage: 'A-04',
  },
  {
    path: '/search',
    page: SearchPage,
    title: 'Search',
    description:
      'Keyword search over meetings, decisions, risks, tasks and transcripts (Extended).',
    workPackage: 'A-06',
  },
  {
    path: '/notifications',
    page: NotificationsPage,
    title: 'Notifications',
    description: 'Assigned tasks, meeting changes and pending reviews (Extended).',
    workPackage: 'A-06',
  },
  {
    path: '/admin/users',
    page: UsersPage,
    title: 'Users',
    description:
      "The organization's accounts: the CEO and the HR Manager invite users, change roles and deactivate accounts.",
    workPackage: 'A-02',
  },
  {
    path: '/admin/settings',
    page: OrgSettingsPage,
    title: 'Organization settings',
    description: 'Retention, consent text, default language and the audit log.',
    workPackage: 'A-02',
  },
  {
    path: '/admin/audit-log',
    page: AuditLogPage,
    title: 'Audit log',
    description: 'Record of sign-ins, role changes and other system actions.',
    workPackage: 'A-02',
  },
  {
    path: '/profile',
    page: ProfilePage,
    title: 'Profile',
    description: 'Your name, department and password.',
    workPackage: 'A-02',
  },
  {
    path: '/platform/organizations',
    page: OrganizationsPage,
    title: 'Organizations',
    description:
      'Platform Super Admin: approve or reject access requests, suspend or reactivate organizations, first account links.',
    workPackage: 'A-02',
  },
  {
    path: '/platform/audit-log',
    page: PlatformAuditLogPage,
    title: 'Platform audit log',
    description: 'Platform Super Admin: what happened across all organizations.',
    workPackage: 'A-02',
  },
]

export const APP_ROUTES: AppRoute[] = SCREENS.map((screen) => ({
  ...screen,
  roles: ROUTE_ACCESS[screen.path],
}))
