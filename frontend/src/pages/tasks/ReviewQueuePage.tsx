import { useCallback, useState } from 'react'
import { ApiRequestError } from '../../api/errors'
import { approveTask, approveTasks, editTask, rejectTask, reviewQueue } from '../../api/tasks'
import { userDirectory } from '../../api/users'
import Badge from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Input from '../../components/Input/Input'
import MachineTag from '../../components/MachineTag/MachineTag'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import Textarea from '../../components/Textarea/Textarea'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { formatDue } from '../../lib/tasks'
import { ROLE_LABELS, TASK_TITLE_MAX, type DirectoryEntry, type Task } from '../../types'
import SourcePassages from './SourcePassages'
import styles from './tasks.module.css'

interface TaskFormProps {
  task: Task
  directory: DirectoryEntry[]
  onDone: (task: Task, message: string) => void
  onSaved: (task: Task) => void
  onNext: (() => void) | null
}

/** Details of one suggested task: edit, pick the owner, approve or reject (UC-17). */
function TaskForm({ task, directory, onDone, onSaved, onNext }: TaskFormProps) {
  const { showToast } = useToast()
  const [title, setTitle] = useState(task.title)
  const [description, setDescription] = useState(task.description)
  const [ownerId, setOwnerId] = useState(task.ownerId ?? '')
  const [dueDate, setDueDate] = useState(task.dueDate ?? '')
  const [errors, setErrors] = useState<{ title?: string; owner?: string }>({})
  const [submitError, setSubmitError] = useState('')
  const [busy, setBusy] = useState<'approve' | 'save' | 'reject' | null>(null)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')

  const nameOf = (id: string | null) => directory.find((p) => p.id === id)?.name ?? null
  const suggestedName = nameOf(task.suggestedOwnerId)
  const people = directory.map((p) => ({ id: p.id, name: p.name }))

  function changes() {
    return {
      title: title.trim(),
      description: description.trim(),
      ownerId: ownerId || null,
      dueDate: dueDate || null,
    }
  }

  function check(needOwner: boolean) {
    const found = {
      title: !title.trim() ? 'Enter a title.' : undefined,
      owner: needOwner && !ownerId ? 'Select an owner before approving.' : undefined,
    }
    setErrors(found)
    return !found.title && !found.owner
  }

  async function run(kind: 'approve' | 'save' | 'reject') {
    setSubmitError('')
    if (kind !== 'reject' && !check(kind === 'approve')) return
    setBusy(kind)
    try {
      if (kind === 'approve') {
        const approved = await approveTask(task.id, changes())
        onDone(approved, `“${approved.title}” approved and assigned to ${approved.ownerName}.`)
      } else if (kind === 'reject') {
        const rejected = await rejectTask(task.id, reason.trim() || undefined)
        setRejecting(false)
        onDone(rejected, `“${rejected.title}” rejected.`)
      } else {
        onSaved(await editTask(task.id, changes()))
        showToast('Changes saved.', 'success')
        setBusy(null)
      }
    } catch (error) {
      setSubmitError(
        error instanceof ApiRequestError ? error.message : 'Could not save. Try again.',
      )
      setRejecting(false)
      setBusy(null)
    }
  }

  return (
    <section className={styles.detail} aria-label="Task details">
      <div className={styles.detailHead}>
        <span className={styles.eyebrow}>
          Task details · <bdi>{task.meetingTitle}</bdi>
        </span>
        {task.origin === 'SYSTEM' && <MachineTag />}
      </div>
      {submitError && <Notice tone="danger">{submitError}</Notice>}

      <Input
        label="Title"
        value={title}
        maxLength={TASK_TITLE_MAX}
        error={errors.title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Textarea
        label="Description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <div className={styles.twoColumns}>
        <Select
          label="Owner"
          placeholder="Choose the owner…"
          options={directory.map((p) => ({
            value: p.id,
            label: `${p.name} (${ROLE_LABELS[p.role]})`,
          }))}
          value={ownerId}
          error={errors.owner}
          onChange={(event) => {
            setOwnerId(event.target.value)
            setErrors((current) => ({ ...current, owner: undefined }))
          }}
        />
        <Input
          label="Due date"
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
        />
      </div>

      <div className={styles.why}>
        <h3 className={styles.smallTitle}>Why this owner</h3>
        <dl className={styles.ownerFacts}>
          <dt>Suggested from the meeting</dt>
          <dd>{suggestedName ?? 'No one: the system could not tell who should do it.'}</dd>
          <dt>Owner after review</dt>
          <dd>{nameOf(ownerId) ?? 'Not chosen yet'}</dd>
        </dl>
        {task.ownerCandidates.length > 1 && (
          <Notice tone="warning">
            More than one person matches the name:{' '}
            {task.ownerCandidates.map((c) => c.name).join(', ')}. Choose the right one.
          </Notice>
        )}
        {task.ownerReason && <p className={styles.muted}>{task.ownerReason}</p>}
        <h3 className={styles.smallTitle}>From the meeting</h3>
        <SourcePassages
          meetingId={task.meetingId}
          segmentIds={task.sourceSegmentIds}
          people={people}
        />
      </div>

      <div className={styles.buttons}>
        <Button
          loading={busy === 'approve'}
          disabled={busy !== null}
          onClick={() => void run('approve')}
        >
          Approve
        </Button>
        <Button
          variant="secondary"
          loading={busy === 'save'}
          disabled={busy !== null}
          onClick={() => void run('save')}
        >
          Save changes
        </Button>
        <Button variant="danger" disabled={busy !== null} onClick={() => setRejecting(true)}>
          Reject
        </Button>
        {onNext && (
          <Button variant="ghost" className={styles.pushRight} onClick={onNext}>
            Next task
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={rejecting}
        title={`Reject “${task.title}”?`}
        confirmLabel="Reject task"
        cancelLabel="Keep task"
        danger
        busy={busy === 'reject'}
        onConfirm={() => void run('reject')}
        onCancel={() => setRejecting(false)}
      >
        <p>A rejected task is final. It stays in the history but is not assigned.</p>
        <Textarea
          label="Reason (optional)"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </ConfirmDialog>
    </section>
  )
}

/** SC-09 Task review queue: suggested tasks of meetings the user may review (BR-03). */
export default function ReviewQueuePage() {
  const { showToast } = useToast()
  const loadQueue = useCallback(() => Promise.all([reviewQueue(), userDirectory()]), [])
  const data = useAsync(loadQueue)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [checked, setChecked] = useState<string[]>([])
  const [batchBusy, setBatchBusy] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])

  const tasks = data.data?.[0] ?? []
  const directory = data.data?.[1] ?? []
  const selected = tasks.find((t) => t.id === selectedId) ?? tasks[0] ?? null
  const index = selected ? tasks.indexOf(selected) : -1
  const groups = [...new Set(tasks.map((t) => t.meetingId))].map((meetingId) => ({
    meetingId,
    title: tasks.find((t) => t.meetingId === meetingId)!.meetingTitle,
    tasks: tasks.filter((t) => t.meetingId === meetingId),
  }))

  function removeTasks(ids: string[]) {
    data.setData((current) => [current![0].filter((t) => !ids.includes(t.id)), current![1]])
    setChecked((current) => current.filter((id) => !ids.includes(id)))
  }

  function replaceTask(task: Task) {
    data.setData((current) => [current![0].map((t) => (t.id === task.id ? task : t)), current![1]])
  }

  async function approveChecked() {
    setBatchBusy(true)
    setSkipped([])
    try {
      const result = await approveTasks(checked)
      removeTasks(result.approved.map((t) => t.id))
      if (result.approved.length) {
        showToast(
          `${result.approved.length} ${result.approved.length === 1 ? 'task' : 'tasks'} approved.`,
          'success',
        )
      }
      setSkipped(
        result.skipped.map(
          (s) => `${tasks.find((t) => t.id === s.taskId)?.title ?? s.taskId}: ${s.reason}`,
        ),
      )
    } catch (error) {
      setSkipped([error instanceof ApiRequestError ? error.message : 'Could not approve.'])
    } finally {
      setBatchBusy(false)
    }
  }

  let body
  if (data.error) {
    body = (
      <Notice tone="danger">
        {data.error instanceof ApiRequestError
          ? data.error.message
          : 'Could not load the review queue. Try again in a moment.'}
      </Notice>
    )
  } else if (!data.data) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (tasks.length === 0) {
    body = (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>No suggested tasks wait for your review.</p>
        <p className={styles.muted}>
          Tasks found in meetings you organize appear here after processing.
        </p>
      </div>
    )
  } else {
    body = (
      <div className={styles.split}>
        <div className={styles.listCard}>
          {groups.map((group) => (
            <section key={group.meetingId} aria-label={group.title}>
              <h2 className={styles.groupTitle}>
                {group.title} · {group.tasks.length} {group.tasks.length === 1 ? 'task' : 'tasks'}
              </h2>
              <ul className={styles.queue}>
                {group.tasks.map((task) => (
                  <li
                    key={task.id}
                    className={
                      task.id === selected?.id ? `${styles.row} ${styles.rowOn}` : styles.row
                    }
                  >
                    <input
                      type="checkbox"
                      className={styles.check}
                      aria-label={`Select ${task.title}`}
                      checked={checked.includes(task.id)}
                      onChange={(event) =>
                        setChecked((current) =>
                          event.target.checked
                            ? [...current, task.id]
                            : current.filter((id) => id !== task.id),
                        )
                      }
                    />
                    <button
                      type="button"
                      className={styles.rowButton}
                      aria-current={task.id === selected?.id ? 'true' : undefined}
                      onClick={() => setSelectedId(task.id)}
                    >
                      <bdi className={styles.rowTitle}>{task.title}</bdi>
                      <span className={styles.muted}>
                        {task.ownerName ?? 'No owner found'}
                        {task.dueDate && ` · ${formatDue(task.dueDate)}`}
                      </span>
                    </button>
                    {!task.ownerId && <Badge tone="danger">Owner needed</Badge>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {selected && (
          <TaskForm
            key={selected.id}
            task={selected}
            directory={directory}
            onSaved={replaceTask}
            onDone={(task, message) => {
              const next = tasks[index + 1] ?? tasks[index - 1] ?? null
              removeTasks([task.id])
              setSelectedId(next?.id ?? null)
              showToast(message, 'success')
            }}
            onNext={
              tasks.length > 1 ? () => setSelectedId(tasks[(index + 1) % tasks.length].id) : null
            }
          />
        )}
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={`${tasks.length} suggested ${tasks.length === 1 ? 'task' : 'tasks'}`}
        title="Review queue"
        actions={
          tasks.length > 0 && (
            <Button
              disabled={checked.length === 0}
              loading={batchBusy}
              onClick={() => void approveChecked()}
            >
              Approve selected ({checked.length})
            </Button>
          )
        }
      />
      {skipped.length > 0 && (
        <Notice tone="warning">
          Some tasks were not approved:
          <ul>
            {skipped.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Notice>
      )}
      {body}
    </div>
  )
}
