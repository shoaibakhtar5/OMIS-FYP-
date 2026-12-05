import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { getMeeting } from '../../api/meetings'
import { myTasks, taskHistory, updateTaskStatus } from '../../api/tasks'
import Badge from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Tabs from '../../components/Tabs/Tabs'
import { panelId, tabId } from '../../components/Tabs/tabIds'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { assigneeActions, dueState, formatDue, taskBadge } from '../../lib/tasks'
import type { Task, TaskHistoryEntry, TaskStatus } from '../../types'
import SourcePassages from './SourcePassages'
import styles from './tasks.module.css'

type Group = 'all' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED'

const GROUPS: { id: Group; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'APPROVED', label: 'To do' },
  { id: 'IN_PROGRESS', label: 'In progress' },
  { id: 'COMPLETED', label: 'Completed' },
]

/** Open work first, then by due date; completed tasks last. */
const ORDER: Record<TaskStatus, number> = {
  IN_PROGRESS: 0,
  APPROVED: 1,
  SUGGESTED: 2,
  COMPLETED: 3,
  REJECTED: 4,
}

function byUrgency(a: Task, b: Task) {
  return (
    ORDER[a.status] - ORDER[b.status] || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
  )
}

const historyDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Karachi',
})

function historyText(entry: TaskHistoryEntry, userId: string): string {
  const who = entry.userId === userId ? 'you' : (entry.userName ?? 'the system')
  const to = entry.newValues.status
  switch (entry.action) {
    case 'CREATED':
      return `Created by ${who}`
    case 'APPROVED':
      return `Approved by ${who}`
    case 'REJECTED':
      return `Rejected by ${who}`
    case 'EDITED':
      return `Edited by ${who}`
    case 'REASSIGNED':
      return `Reassigned by ${who}`
    case 'STATUS_CHANGED':
      if (to === 'IN_PROGRESS' && entry.oldValues.status === 'COMPLETED')
        return `Reopened by ${who}`
      return to === 'IN_PROGRESS' ? `Started by ${who}` : `Completed by ${who}`
  }
}

/** Side panel: where the task came from and what happened to it. */
function TaskDetail({ task, userId }: { task: Task; userId: string }) {
  const load = useCallback(
    () =>
      Promise.all([
        taskHistory(task.id),
        getMeeting(task.meetingId)
          .then((m) => [m.organizer, ...m.participants])
          .catch(() => []),
      ]),
    [task.id, task.meetingId],
  )
  const data = useAsync(load)
  const [history, people] = data.data ?? [[], []]

  return (
    <section className={styles.detail} aria-label="Selected task">
      <span className={styles.eyebrow}>Selected task</span>
      <h2 dir="auto">{task.title}</h2>
      <p className={styles.muted}>
        <Link to={`/meetings/${task.meetingId}?tab=tasks`}>
          <bdi>{task.meetingTitle}</bdi>
        </Link>
        {task.dueDate && ` · due ${formatDue(task.dueDate)}`}
      </p>
      {task.description && <p>{task.description}</p>}
      <h3 className={styles.smallTitle}>From the meeting</h3>
      {data.data && (
        <SourcePassages
          meetingId={task.meetingId}
          segmentIds={task.sourceSegmentIds}
          people={people}
        />
      )}
      <h3 className={styles.smallTitle}>History</h3>
      {history.length === 0 ? (
        <p className={styles.muted}>No changes yet.</p>
      ) : (
        <ul className={styles.history}>
          {history.map((entry) => (
            <li key={entry.id}>
              <span className={styles.mono}>{historyDate.format(new Date(entry.at))}</span>
              <span>{historyText(entry, userId)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** SC-10 My tasks (UC-19): only status changes allowed by SRS Table 16 are offered. */
export default function MyTasksPage() {
  const { user } = useCurrentUser()
  const { showToast } = useToast()
  const load = useCallback(() => myTasks({ pageSize: 200 }), [])
  const tasks = useAsync(load)
  const [group, setGroup] = useState<Group>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  if (!user) return null
  const all = [...(tasks.data?.items ?? [])].sort(byUrgency)
  const shown = group === 'all' ? all : all.filter((t) => t.status === group)
  const selected = all.find((t) => t.id === selectedId) ?? shown[0] ?? null
  const count = (g: Group) => (g === 'all' ? all.length : all.filter((t) => t.status === g).length)

  async function move(task: Task, to: TaskStatus, label: string) {
    setError('')
    setBusyId(task.id)
    try {
      const updated = await updateTaskStatus(task.id, to)
      tasks.setData((page) => ({
        ...page!,
        items: page!.items.map((t) => (t.id === updated.id ? updated : t)),
      }))
      const verb = label === 'Start' ? 'started' : label === 'Reopen' ? 'reopened' : 'completed'
      showToast(`“${task.title}” ${verb}.`, 'success')
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change the status.')
    } finally {
      setBusyId(null)
    }
  }

  let body
  if (tasks.error) {
    body = (
      <Notice tone="danger">
        {tasks.error instanceof ApiRequestError
          ? tasks.error.message
          : 'Could not load your tasks. Try again in a moment.'}
      </Notice>
    )
  } else if (!tasks.data) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (shown.length === 0) {
    body = (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>
          {all.length === 0 ? 'No tasks are assigned to you yet.' : 'No tasks in this group.'}
        </p>
        <p className={styles.muted}>Approved tasks from your meetings appear here.</p>
      </div>
    )
  } else {
    body = (
      <div className={`${styles.split} ${styles.splitListFirst}`}>
        <div className={styles.tableCard} role="region" aria-label="Your tasks" tabIndex={0}>
          <table className={styles.taskTable}>
            <caption className="visually-hidden">Your tasks</caption>
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Meeting</th>
                <th scope="col">Due</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((task) => {
                const badge = taskBadge(task.status)
                const due = dueState(task.dueDate, task.status)
                return (
                  <tr key={task.id} aria-selected={task.id === selected?.id}>
                    <td>
                      <button
                        type="button"
                        className={`${styles.rowButton} ${task.status === 'COMPLETED' ? styles.done : ''}`}
                        onClick={() => setSelectedId(task.id)}
                      >
                        <bdi className={styles.rowTitle}>{task.title}</bdi>
                      </button>
                    </td>
                    <td>
                      <bdi>{task.meetingTitle}</bdi>
                    </td>
                    <td className={styles.nowrap}>
                      {task.dueDate ? (
                        <span
                          className={
                            due === 'overdue' ? styles.overdue : due === 'soon' ? styles.soon : ''
                          }
                        >
                          {formatDue(task.dueDate)}
                          {due === 'overdue' && <span className="visually-hidden"> (overdue)</span>}
                          {due === 'soon' && <span className="visually-hidden"> (due soon)</span>}
                        </span>
                      ) : (
                        <span className={styles.muted}>No date</span>
                      )}
                    </td>
                    <td className={styles.nowrap}>
                      {due === 'overdue' ? (
                        <Badge tone="danger">Overdue</Badge>
                      ) : (
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      )}
                    </td>
                    <td>
                      <div className={styles.buttons}>
                        {assigneeActions(task.status).map((action) => (
                          <Button
                            key={action.to}
                            size="sm"
                            variant={
                              action.label === 'Reopen'
                                ? 'ghost'
                                : action.to === 'COMPLETED'
                                  ? 'primary'
                                  : 'secondary'
                            }
                            disabled={busyId !== null}
                            loading={busyId === task.id}
                            aria-label={`${action.label} ${task.title}`}
                            onClick={() => void move(task, action.to, action.label)}
                          >
                            {action.label}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {selected && <TaskDetail key={selected.id} task={selected} userId={user.id} />}
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <PageHeader eyebrow={user.name} title="My tasks" />
      {error && <Notice tone="danger">{error}</Notice>}
      <Tabs
        label="Task groups"
        idPrefix="mytasks"
        value={group}
        onChange={setGroup}
        tabs={GROUPS.map((g) => ({ ...g, count: tasks.data ? count(g.id) : undefined }))}
      />
      <div role="tabpanel" id={panelId('mytasks', group)} aria-labelledby={tabId('mytasks', group)}>
        {body}
      </div>
    </div>
  )
}
