import { Link } from 'react-router'
import { BarList, ColumnChart, StackedBar } from '../../components/Charts/Charts'
import MachineTag from '../../components/MachineTag/MachineTag'
import Notice from '../../components/Notice/Notice'
import { countStatuses, taskStatusSegments } from '../../lib/dashboard'
import { formatBytes } from '../../lib/recordingFile'
import {
  PROCESSING_STATUS_LABELS,
  ROLE_LABELS,
  ROLES,
  type CeoDashboard,
  type EmployeeDashboard,
  type HrDashboard,
  type MarketingDashboard,
  type PmDashboard,
  type ProcessingStatus,
  type SuperAdminDashboard,
} from '../../types'
import styles from './dashboard.module.css'
import { MeetingRows, Panel, StatCard, TaskRows } from './widgets'

export interface WeekCount {
  label: string
  count: number
}

function MeetingsPerWeek({ weeks }: { weeks: WeekCount[] }) {
  return (
    <Panel title="Meetings per week">
      <ColumnChart
        label="Meetings per week, last 8 weeks"
        items={weeks.map((w) => ({ label: w.label, value: w.count }))}
      />
    </Panel>
  )
}

const thisWeek = (weeks: WeekCount[]) => weeks[weeks.length - 1]?.count ?? 0

/** SC-03a: the whole organization at a glance (SRS Table 17). */
export function CeoView({ data, weeks }: { data: CeoDashboard; weeks: WeekCount[] }) {
  const open = data.tasksByStatus.APPROVED + data.tasksByStatus.IN_PROGRESS
  return (
    <>
      <div className={styles.stats}>
        <StatCard label="Open tasks" value={open} note="Approved or in progress" />
        <StatCard
          label="Review overdue"
          value={data.reviewOverdue}
          note="Suggested more than 7 days ago"
          alert={data.reviewOverdue > 0}
        />
        <StatCard label="Open risks" value={data.openRisks.length} />
        <StatCard label="Meetings this week" value={thisWeek(weeks)} />
      </div>
      <div className={styles.grid}>
        <div className={styles.column}>
          <Panel title="Latest meetings" action={<Link to="/meetings">All meetings</Link>}>
            {data.latestMeetings.length === 0 ? (
              <p className={styles.muted}>No processed meetings yet.</p>
            ) : (
              <ul className={styles.rows}>
                {data.latestMeetings.map((m) => (
                  <li key={m.id} className={styles.meetingSummary}>
                    <MeetingRows meetings={[m]} empty="" />
                    {m.summary && (
                      <p className={styles.summaryText}>
                        {m.summary} <MachineTag />
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Decisions" action={<MachineTag />}>
            {data.decisions.length === 0 ? (
              <p className={styles.muted}>No decisions yet.</p>
            ) : (
              <ul className={styles.rows}>
                {data.decisions.map((d) => (
                  <li key={d.id} className={styles.row}>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>{d.statement}</span>
                    </span>
                    <Link className={styles.muted} to={`/meetings/${d.meetingId}?tab=decisions`}>
                      {d.meetingTitle}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className={styles.column}>
          <Panel title="Tasks by status">
            <StackedBar label="Tasks by status" segments={taskStatusSegments(data.tasksByStatus)} />
          </Panel>
          <Panel title="Open risks" action={<MachineTag />}>
            {data.openRisks.length === 0 ? (
              <p className={styles.muted}>No open risks.</p>
            ) : (
              <ul className={styles.rows}>
                {data.openRisks.map((r) => (
                  <li key={r.id} className={styles.row}>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>{r.description}</span>
                      <span className={styles.muted}>
                        {r.raisedBy ? `Raised by ${r.raisedBy} · ` : ''}
                        <Link to={`/meetings/${r.meetingId}?tab=risks`}>{r.meetingTitle}</Link>
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <MeetingsPerWeek weeks={weeks} />
        </div>
      </div>
    </>
  )
}

/** SC-03b: review work and the team's open tasks. */
export function PmView({ data, weeks }: { data: PmDashboard; weeks: WeekCount[] }) {
  return (
    <>
      <div className={styles.stats}>
        <StatCard
          label="Waiting for your review"
          value={data.reviewQueueCount}
          note="Suggested tasks"
        />
        <StatCard label="Open tasks in your meetings" value={data.openTasks.length} />
        <StatCard label="Overdue" value={data.overdueCount} alert={data.overdueCount > 0} />
      </div>
      <div className={styles.grid}>
        <div className={styles.column}>
          <Panel title="Open tasks per person">
            {data.openTasksPerAssignee.length === 0 ? (
              <p className={styles.muted}>No open tasks.</p>
            ) : (
              <BarList
                label="Open tasks per person"
                items={data.openTasksPerAssignee.map((a) => ({
                  label: a.user.name,
                  value: a.count,
                }))}
              />
            )}
          </Panel>
          <Panel title="Open tasks">
            <TaskRows tasks={data.openTasks} empty="No open tasks in your meetings." />
          </Panel>
        </div>
        <div className={styles.column}>
          <Panel title="Review queue">
            <p className={styles.muted}>
              {data.reviewQueueCount === 0
                ? 'Nothing waits for your review.'
                : `${data.reviewQueueCount} suggested ${data.reviewQueueCount === 1 ? 'task waits' : 'tasks wait'} for your decision.`}
            </p>
            <Link className={styles.buttonLink} to="/tasks/review">
              Open review queue
            </Link>
          </Panel>
          <Panel title="Open tasks by status">
            <StackedBar
              label="Open tasks by status"
              segments={taskStatusSegments(countStatuses(data.openTasks)).slice(1, 3)}
            />
          </Panel>
          <Panel title="Recent meetings">
            <MeetingRows meetings={data.recentMeetings} empty="No recent meetings." />
          </Panel>
          <MeetingsPerWeek weeks={weeks} />
        </div>
      </div>
    </>
  )
}

/** SC-03c: the user's own week. */
export function EmployeeView({ data, weeks }: { data: EmployeeDashboard; weeks: WeekCount[] }) {
  const live = data.upcomingMeetings.filter((m) => m.status === 'IN_PROGRESS')
  const upcoming = data.upcomingMeetings.filter((m) => m.status === 'SCHEDULED')
  return (
    <>
      <div className={styles.stats}>
        <StatCard label="Open tasks" value={data.openTasks.length} />
        <StatCard label="Overdue" value={data.overdueCount} alert={data.overdueCount > 0} />
        <StatCard label="Upcoming meetings" value={upcoming.length} />
      </div>
      <div className={styles.grid}>
        <div className={styles.column}>
          <Panel title="My tasks" action={<Link to="/tasks/mine">View all</Link>}>
            <TaskRows tasks={data.openTasks} empty="No open tasks. Nice." />
          </Panel>
          <Panel title="My tasks by status">
            <StackedBar
              label="My open tasks by status"
              segments={taskStatusSegments(countStatuses(data.openTasks)).slice(1, 3)}
            />
          </Panel>
        </div>
        <div className={styles.column}>
          {live.map((m) => (
            <Panel key={m.id} title="Happening now">
              <p className={styles.rowTitle}>{m.title}</p>
              <Link className={styles.buttonLink} to={`/meetings/${m.id}/join`}>
                Join meeting
              </Link>
            </Panel>
          ))}
          <Panel title="Upcoming">
            <MeetingRows meetings={upcoming} empty="No meetings planned." />
          </Panel>
          <Panel title="Recent meetings">
            <MeetingRows meetings={data.recentMeetings} empty="No recent meetings." />
          </Panel>
          <MeetingsPerWeek weeks={weeks} />
        </div>
      </div>
    </>
  )
}

/** Marketing view: own meetings and the department's open work. */
export function MarketingView({ data, weeks }: { data: MarketingDashboard; weeks: WeekCount[] }) {
  return (
    <>
      <div className={styles.stats}>
        <StatCard label="Meetings you organized" value={data.ownMeetings.length} />
        <StatCard label="Tasks from your meetings" value={data.ownMeetingTasks.length} />
        <StatCard label="Open tasks in your department" value={data.departmentOpenTasks.length} />
      </div>
      <div className={styles.grid}>
        <div className={styles.column}>
          <Panel title="Your meetings">
            <MeetingRows
              meetings={data.ownMeetings}
              empty="You have not organized a meeting yet."
            />
          </Panel>
          <Panel title="Department open tasks">
            <TaskRows tasks={data.departmentOpenTasks} empty="No open tasks in your department." />
          </Panel>
        </div>
        <div className={styles.column}>
          <Panel title="Tasks from your meetings">
            <StackedBar
              label="Tasks from your meetings by status"
              segments={taskStatusSegments(countStatuses(data.ownMeetingTasks))}
            />
          </Panel>
          <MeetingsPerWeek weeks={weeks} />
        </div>
      </div>
    </>
  )
}

/**
 * HR view: participation in aggregate, by department. It never shows a
 * person, a transcript, a summary or a task (BR-08, NFR-SAF-04).
 */
export function HrView({ data, weeks }: { data: HrDashboard; weeks: WeekCount[] }) {
  const departments = data.participationByDepartment
  return (
    <>
      <div className={styles.stats}>
        <StatCard label="Departments with meetings" value={departments.length} />
        <StatCard label="Meetings you organized" value={data.ownMeetings.length} />
        <StatCard label="Meetings this week" value={thisWeek(weeks)} />
      </div>
      <Notice tone="info">
        These figures are totals per department. They never show individual people or what was said
        in a meeting.
      </Notice>
      <div className={styles.grid}>
        <div className={styles.column}>
          <Panel title="Participation by department">
            {departments.length === 0 ? (
              <p className={styles.muted}>No meetings have been held yet.</p>
            ) : (
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Department</th>
                    <th scope="col">Meetings held</th>
                    <th scope="col">Average present</th>
                    <th scope="col">Speaking share</th>
                  </tr>
                </thead>
                <tbody>
                  {departments.map((d) => (
                    <tr key={d.department}>
                      <th scope="row">{d.department}</th>
                      <td>{d.meetingsHeld}</td>
                      <td>{d.averageParticipants}</td>
                      <td>{Math.round(d.speakingShare * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          <Panel title="Speaking share by department">
            <BarList
              label="Share of invited people who spoke, by department"
              max={1}
              items={departments.map((d) => ({
                label: d.department,
                value: d.speakingShare,
                display: `${Math.round(d.speakingShare * 100)}%`,
              }))}
            />
          </Panel>
        </div>
        <div className={styles.column}>
          <MeetingsPerWeek weeks={weeks} />
        </div>
      </div>
    </>
  )
}

/** Super Admin: system status only, no meeting content (BR-07). */
export function AdminView({ data }: { data: SuperAdminDashboard }) {
  const queue = Object.entries(data.processingQueue) as [ProcessingStatus, number][]
  return (
    <>
      <div className={styles.stats}>
        <StatCard
          label="Users"
          value={Object.values(data.usersByRole).reduce((sum, n) => sum + n, 0)}
        />
        <StatCard label="Recordings stored" value={formatBytes(data.storageUsedBytes)} />
        <StatCard
          label="Failed processing"
          value={data.processingQueue.FAILED ?? 0}
          alert={(data.processingQueue.FAILED ?? 0) > 0}
        />
      </div>
      <div className={styles.grid}>
        <div className={styles.column}>
          <Panel title="Users by role" action={<Link to="/admin/users">Manage users</Link>}>
            <BarList
              label="Users by role"
              items={ROLES.map((role) => ({
                label: ROLE_LABELS[role],
                value: data.usersByRole[role],
              }))}
            />
          </Panel>
        </div>
        <div className={styles.column}>
          <Panel title="Processing">
            <BarList
              label="Recordings by processing status"
              items={queue.map(([status, count]) => ({
                label: PROCESSING_STATUS_LABELS[status],
                value: count,
              }))}
            />
          </Panel>
          <Panel title="Recent activity" action={<Link to="/admin/audit-log">Audit log</Link>}>
            <ul className={styles.rows}>
              {data.recentAuditEvents.map((e) => (
                <li key={e.id} className={styles.row}>
                  <span className={styles.rowMain}>
                    <span className={styles.mono}>{e.action}</span>
                    <span className={styles.muted}>{e.actorName ?? 'System'}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  )
}
