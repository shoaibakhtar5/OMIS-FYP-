import { useState } from 'react'
import { Link } from 'react-router'
import { BarList, StackedBar } from '../../components/Charts/Charts'
import Input from '../../components/Input/Input'
import MachineTag from '../../components/MachineTag/MachineTag'
import Notice from '../../components/Notice/Notice'
import { countStatuses, decisionRange, taskStatusSegments } from '../../lib/dashboard'
import { formatMeetingDate } from '../../lib/meetings'
import type { DashboardQuery, TaskStatus } from '../../types'
import styles from './dashboard.module.css'
import Widget from './Widget'
import { Count, MeetingRows, TaskRows } from './widgets'

/*
  The widgets of each role, exactly as in SRS Table 17. Every widget loads
  on its own (FR-DB-07) and every item links to its detail page (FR-DB-06).
*/

interface ViewProps {
  query: Omit<DashboardQuery, 'widget'>
}

/** Approved and in progress only: the parts of the bar for open tasks. */
const openSegments = (tasks: { status: TaskStatus }[]) =>
  taskStatusSegments(countStatuses(tasks)).slice(1, 3)

/** CEO decisions, filtered by the date of their meeting. */
function DecisionsWidget({ query }: ViewProps) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const backwards = from !== '' && to !== '' && from > to
  // Without dates the decisions follow the page's period.
  const range = backwards ? {} : decisionRange(from, to)
  return (
    <Widget
      name="decisions"
      title="Decisions"
      query={{ ...query, ...range }}
      empty="No decisions in this period."
      action={<MachineTag />}
      filters={
        <div className={styles.filters}>
          <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input
            label="To"
            type="date"
            value={to}
            error={backwards ? 'Choose a date after From.' : undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      }
    >
      {(decisions) => (
        <ul className={styles.rows}>
          {decisions.map((d) => (
            <li key={d.id} className={styles.row}>
              <span className={styles.rowMain}>
                <Link className={styles.rowTitle} to={`/meetings/${d.meetingId}?tab=decisions`}>
                  {d.statement}
                </Link>
                <span className={styles.muted}>
                  {d.meetingTitle} · {formatMeetingDate(d.date)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  )
}

/** SC-03 CEO: the whole organization at a glance. */
export function CeoView({ query }: ViewProps) {
  return (
    <div className={styles.grid}>
      <div className={styles.column}>
        <Widget
          name="latestMeetings"
          title="Latest meetings"
          query={query}
          empty="No meetings were held in this period."
          action={<Link to="/meetings">All meetings</Link>}
        >
          {(meetings) => (
            <ul className={styles.rows}>
              {meetings.map((m) => (
                <li key={m.id} className={styles.meetingSummary}>
                  <MeetingRows meetings={[m]} />
                  {m.summary && (
                    <p className={styles.summaryText}>
                      {m.summary} <MachineTag />
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Widget>
        <DecisionsWidget query={query} />
      </div>
      <div className={styles.column}>
        <Widget
          name="reviewOverdue"
          title="Review overdue"
          query={query}
          empty="No task has waited more than 7 days for review."
          isEmpty={(n) => n === 0}
          action={<Link to="/tasks/review">Review queue</Link>}
        >
          {(n) => (
            <Count
              value={n}
              note={`suggested ${n === 1 ? 'task' : 'tasks'} older than 7 days`}
              alert
            />
          )}
        </Widget>
        <Widget
          name="tasksByStatus"
          title="Tasks by status"
          query={query}
          empty="No tasks yet."
          isEmpty={(counts) => Object.values(counts).every((n) => n === 0)}
        >
          {(counts) => <StackedBar label="Tasks by status" segments={taskStatusSegments(counts)} />}
        </Widget>
        <Widget
          name="openRisks"
          title="Open risks"
          query={query}
          empty="No open risks."
          action={<MachineTag />}
        >
          {(risks) => (
            <ul className={styles.rows}>
              {risks.map((r) => (
                <li key={r.id} className={styles.row}>
                  <span className={styles.rowMain}>
                    <Link className={styles.rowTitle} to={`/meetings/${r.meetingId}?tab=risks`}>
                      {r.description}
                    </Link>
                    <span className={styles.muted}>
                      {r.raisedBy ? `Raised by ${r.raisedBy} · ` : ''}
                      <bdi>{r.meetingTitle}</bdi>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Widget>
      </div>
    </div>
  )
}

/** SC-03 Project Manager: review work and the open tasks of their meetings. */
export function PmView({ query }: ViewProps) {
  return (
    <div className={styles.grid}>
      <div className={styles.column}>
        <Widget
          name="openTasks"
          title="Open tasks in your meetings"
          query={query}
          empty="No open tasks in your meetings."
        >
          {(tasks) => (
            <>
              <StackedBar label="Open tasks by status" segments={openSegments(tasks)} />
              <TaskRows tasks={tasks} />
            </>
          )}
        </Widget>
        <Widget name="overdueTasks" title="Overdue tasks" query={query} empty="Nothing is overdue.">
          {(tasks) => <TaskRows tasks={tasks} />}
        </Widget>
      </div>
      <div className={styles.column}>
        <Widget
          name="reviewQueueCount"
          title="Review queue"
          query={query}
          empty="Nothing waits for your review."
          isEmpty={(n) => n === 0}
          action={<Link to="/tasks/review">Open review queue</Link>}
        >
          {(n) => (
            <Count
              value={n}
              note={`suggested ${n === 1 ? 'task waits' : 'tasks wait'} for your decision`}
            />
          )}
        </Widget>
        <Widget
          name="openTasksPerAssignee"
          title="Open tasks per person"
          query={query}
          empty="No open tasks."
        >
          {(rows) => (
            <BarList
              label="Open tasks per person"
              items={rows.map((a) => ({ label: a.user.name, value: a.count }))}
            />
          )}
        </Widget>
        <Widget
          name="recentMeetings"
          title="Recent meetings"
          query={query}
          empty="No meetings in this period."
        >
          {(meetings) => <MeetingRows meetings={meetings} />}
        </Widget>
      </div>
    </div>
  )
}

/** SC-03 Employee: the user's own week. */
export function EmployeeView({ query }: ViewProps) {
  return (
    <div className={styles.grid}>
      <div className={styles.column}>
        <Widget
          name="openTasks"
          title="My open tasks"
          query={query}
          empty="No open tasks. Nice."
          action={<Link to="/tasks/mine">View all</Link>}
        >
          {(tasks) => <TaskRows tasks={tasks} />}
        </Widget>
        <Widget name="overdueTasks" title="Overdue tasks" query={query} empty="Nothing is overdue.">
          {(tasks) => <TaskRows tasks={tasks} />}
        </Widget>
      </div>
      <div className={styles.column}>
        <Widget
          name="upcomingMeetings"
          title="Upcoming meetings"
          query={query}
          empty="No meetings planned."
        >
          {(meetings) => <MeetingRows meetings={meetings} />}
        </Widget>
        <Widget
          name="recentMeetings"
          title="Recently attended"
          query={query}
          empty="You attended no meetings in this period."
        >
          {(meetings) => <MeetingRows meetings={meetings} />}
        </Widget>
      </div>
    </div>
  )
}

/** Marketing (Extended): own meetings and the department's open work. */
export function MarketingView({ query }: ViewProps) {
  return (
    <div className={styles.grid}>
      <div className={styles.column}>
        <Widget
          name="ownMeetings"
          title="Your meetings"
          query={query}
          empty="You organized no meetings in this period."
        >
          {(meetings) => <MeetingRows meetings={meetings} />}
        </Widget>
        <Widget
          name="departmentOpenTasks"
          title="Department open tasks"
          query={query}
          empty="No open tasks in your department."
        >
          {(tasks) => <TaskRows tasks={tasks} />}
        </Widget>
      </div>
      <div className={styles.column}>
        <Widget
          name="ownMeetingTasks"
          title="Tasks from your meetings"
          query={query}
          empty="No tasks from your meetings yet."
        >
          {(tasks) => (
            <>
              <StackedBar
                label="Tasks from your meetings by status"
                segments={taskStatusSegments(countStatuses(tasks))}
              />
              <TaskRows tasks={tasks} />
            </>
          )}
        </Widget>
      </div>
    </div>
  )
}

/**
 * HR (Extended): the user's own meetings and, by department only,
 * participation. It never shows a person's participation or what was said
 * (BR-08, FR-DB-08).
 */
export function HrView({ query }: ViewProps) {
  return (
    <div className={styles.grid}>
      <div className={styles.column}>
        <Widget
          name="participationByDepartment"
          title="Participation by department"
          query={query}
          empty="No live meetings were held in this period."
        >
          {(departments) => (
            <>
              <Notice tone="info">
                Totals per department. They never show individual people or what was said.
              </Notice>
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
              <BarList
                label="Share of invited people who spoke, by department"
                max={1}
                items={departments.map((d) => ({
                  label: d.department,
                  value: d.speakingShare,
                  display: `${Math.round(d.speakingShare * 100)}%`,
                }))}
              />
            </>
          )}
        </Widget>
      </div>
      <div className={styles.column}>
        <Widget
          name="ownMeetings"
          title="Your meetings"
          query={query}
          empty="You organized no meetings in this period."
        >
          {(meetings) => <MeetingRows meetings={meetings} />}
        </Widget>
        <Widget
          name="ownMeetingTasks"
          title="Tasks from your meetings"
          query={query}
          empty="No tasks from your meetings yet."
        >
          {(tasks) => <TaskRows tasks={tasks} />}
        </Widget>
      </div>
    </div>
  )
}
