import { useCallback, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { getAnalysis, getMeeting, getTranscript, listMeetingTasks } from '../../api/meetings'
import AvatarStack from '../../components/AvatarStack/AvatarStack'
import Badge from '../../components/Badge/Badge'
import MachineTag from '../../components/MachineTag/MachineTag'
import Notice from '../../components/Notice/Notice'
import ProcessingStatus from '../../components/ProcessingStatus/ProcessingStatus'
import Tabs from '../../components/Tabs/Tabs'
import { panelId, tabId } from '../../components/Tabs/tabIds'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { formatMeetingDate, meetingBadge, processingLabel, relationTo } from '../../lib/meetings'
import { dueState, formatDue, taskBadge } from '../../lib/tasks'
import { firstOffset, formatOffset } from '../../lib/transcript'
import {
  LANGUAGE_LABELS,
  type Meeting,
  type MeetingAnalysis,
  type RecordingStatusResponse,
  type Task,
  type TranscriptSegment,
} from '../../types'
import styles from './record.module.css'
import RerunAnalysis from './RerunAnalysis'
import RecordingPlayer, {
  type PlayerHandle,
} from '../../components/RecordingPlayer/RecordingPlayer'
import TranscriptPanel, { type Highlight } from './TranscriptPanel'
import LoadError from '../LoadError'

type RecordTab = 'summary' | 'decisions' | 'risks' | 'transcript' | 'tasks'
const TABS: RecordTab[] = ['summary', 'decisions', 'risks', 'transcript', 'tasks']

/** An analysis or transcript that is not ready yet is not an error. */
async function unlessNotReady<T>(load: Promise<T>): Promise<T | null> {
  try {
    return await load
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'NOT_READY') return null
    throw error
  }
}

interface RecordData {
  segments: TranscriptSegment[] | null
  analysis: MeetingAnalysis | null
  tasks: Task[]
}

interface SourceButtonProps {
  label: string
  segmentIds: string[]
  onShow: (highlight: Highlight) => void
}

function SourceButton({ label, segmentIds, onShow }: SourceButtonProps) {
  if (segmentIds.length === 0) return null
  return (
    <button
      type="button"
      className={styles.sourceButton}
      onClick={() => onShow({ label, segmentIds })}
    >
      Show in transcript
    </button>
  )
}

/** Shown instead of the record while there is nothing to read yet. */
function NotReady({ meeting }: { meeting: Meeting }) {
  switch (meeting.status) {
    case 'SCHEDULED':
      return (
        <Notice tone="info">
          This meeting has not taken place yet. Its record appears here once it is processed.
        </Notice>
      )
    case 'CANCELLED':
      return <Notice tone="info">This meeting was cancelled, so it has no record.</Notice>
    case 'IN_PROGRESS':
      return (
        <Notice tone="info">
          This meeting is live. The record appears after the host ends it.{' '}
          <Link to={`/meetings/${meeting.id}/join`}>Join the meeting</Link>
        </Notice>
      )
    case 'ENDED':
      return <Notice tone="info">No recording was made for this meeting.</Notice>
  }
}

interface RecordBodyProps {
  meeting: Meeting
  userId: string
  /** Run number of the analysis shown when the organizer ran it again, if they did. */
  rerunFrom: number | null
  onRerun: (fromRun: number, status: RecordingStatusResponse) => void
  /** Processing has finished: load the meeting again. */
  onReady: () => void
}

function RecordBody({ meeting, userId, rerunFrom, onRerun, onReady }: RecordBodyProps) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab') as RecordTab | null
  const tab: RecordTab = requested && TABS.includes(requested) ? requested : 'summary'
  const fromSearch = params.get('segment')
  const player = useRef<PlayerHandle>(null)
  const [highlight, setHighlight] = useState<Highlight | null>(
    fromSearch ? { label: 'your search result', segmentIds: [fromSearch] } : null,
  )

  const load = useCallback(async (): Promise<RecordData> => {
    const [transcript, analysis, tasks] = await Promise.all([
      getTranscript(meeting.id),
      unlessNotReady(getAnalysis(meeting.id)),
      listMeetingTasks(meeting.id),
    ])
    // The server answers an empty list until the transcript exists; a finished
    // transcript always has passages (the worker fails a recording without speech).
    return { segments: transcript.items.length ? transcript.items : null, analysis, tasks }
  }, [meeting.id])
  const record = useAsync(load)

  const { isOrganizer } = relationTo(meeting, userId)
  const recording = meeting.recording!
  const people = [meeting.organizer, ...meeting.participants]
  const segments = record.data?.segments ?? []
  const analysis = record.data?.analysis ?? null
  const tasks = record.data?.tasks ?? []
  const shownTasks = tasks.filter((t) => t.status !== 'REJECTED')
  const suggested = tasks.filter((t) => t.status === 'SUGGESTED').length
  const canRerun = isOrganizer && recording.status === 'READY'
  // A failed re-run leaves the meeting Ready with the previous analysis (FR-MA-09):
  // the run number has not gone up.
  const rerunFailed =
    rerunFrom !== null &&
    recording.status === 'READY' &&
    analysis !== null &&
    analysis.runNumber <= rerunFrom

  function selectTab(next: RecordTab) {
    setParams(
      (current) => {
        const copy = new URLSearchParams(current)
        copy.set('tab', next)
        copy.delete('segment')
        return copy
      },
      { replace: true },
    )
  }

  function showSource(next: Highlight) {
    setHighlight(next)
    selectTab('transcript')
  }

  const time = (ids: string[]) => {
    const ms = firstOffset(ids, segments)
    return ms === null ? null : <span className={styles.time}>{formatOffset(ms)}</span>
  }

  let panel
  if (record.error) {
    panel = (
      <Notice tone="danger">
        {record.error instanceof ApiRequestError
          ? record.error.message
          : 'Could not load the meeting record. Try again in a moment.'}
      </Notice>
    )
  } else if (record.loading && !record.data) {
    panel = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (tab === 'transcript') {
    panel = record.data?.segments ? (
      <div className={styles.transcriptTab}>
        <RecordingPlayer recordingId={recording.id} ref={player} />
        <TranscriptPanel
          segments={segments}
          people={people}
          source={recording.source}
          highlight={highlight}
          onClearHighlight={() => setHighlight(null)}
          onPlayFrom={(segment) => player.current?.playFrom(segment.startMs)}
        />
      </div>
    ) : (
      <Notice tone="info">The transcript is not ready yet.</Notice>
    )
  } else if (tab === 'tasks') {
    panel = (
      <div className={styles.card}>
        {suggested > 0 && (
          <Notice tone="warning">
            {suggested} suggested {suggested === 1 ? 'task waits' : 'tasks wait'} for review.{' '}
            <Link to="/tasks/review">Open the review queue</Link>
          </Notice>
        )}
        {shownTasks.length === 0 ? (
          <p className={styles.muted}>No tasks for this meeting yet.</p>
        ) : (
          <ul className={styles.list}>
            {shownTasks.map((task) => {
              const badge = taskBadge(task.status)
              const due = dueState(task.dueDate, task.status)
              return (
                <li key={task.id} className={styles.item}>
                  <div className={styles.itemMain}>
                    <span className={styles.itemTitle}>
                      <bdi>{task.title}</bdi>
                      {task.status === 'SUGGESTED' && task.origin === 'SYSTEM' && (
                        <>
                          {' '}
                          <MachineTag />
                        </>
                      )}
                    </span>
                    <span className={styles.muted}>
                      {task.ownerName ?? 'No owner yet'}
                      {task.dueDate && (
                        <span className={due === 'overdue' ? styles.overdue : undefined}>
                          {' · '}due {formatDue(task.dueDate)}
                        </span>
                      )}
                    </span>
                  </div>
                  <SourceButton
                    label={task.title}
                    segmentIds={task.sourceSegmentIds}
                    onShow={showSource}
                  />
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  } else if (!analysis) {
    panel = (
      <Notice tone="info">
        The summary, decisions and risks appear here once the analysis is finished.
      </Notice>
    )
  } else if (tab === 'decisions') {
    panel = (
      <div className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Decisions</h2>
          <MachineTag />
        </div>
        {analysis.decisions.length === 0 ? (
          <p className={styles.muted}>No decisions were found in this meeting.</p>
        ) : (
          <ul className={styles.list}>
            {analysis.decisions.map((decision) => (
              <li key={decision.id} className={styles.item}>
                {time(decision.sourceSegmentIds)}
                <span className={`${styles.itemMain} ${styles.itemTitle}`}>
                  {decision.statement}
                </span>
                <SourceButton
                  label={decision.statement}
                  segmentIds={decision.sourceSegmentIds}
                  onShow={showSource}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  } else if (tab === 'risks') {
    panel = (
      <div className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Risks</h2>
          <MachineTag />
        </div>
        {analysis.risks.length === 0 ? (
          <p className={styles.muted}>No risks were raised in this meeting.</p>
        ) : (
          <ul className={styles.list}>
            {analysis.risks.map((risk) => (
              <li key={risk.id} className={styles.item}>
                <div className={styles.itemMain}>
                  <span className={styles.itemTitle}>{risk.description}</span>
                  <span className={styles.muted}>
                    {risk.raisedBy ? `Raised by ${risk.raisedBy}` : 'Raised in the meeting'}
                  </span>
                </div>
                {time(risk.sourceSegmentIds)}
                <SourceButton
                  label={risk.description}
                  segmentIds={risk.sourceSegmentIds}
                  onShow={showSource}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  } else {
    const approved = shownTasks.filter((t) => t.status !== 'SUGGESTED')
    panel = (
      <div className={styles.summaryGrid}>
        <div className={styles.card}>
          <div className={styles.cardHead}>
            <h2 className={styles.cardTitle}>Summary</h2>
            <MachineTag />
          </div>
          <p className={styles.summary} lang={analysis.language} dir="auto">
            {analysis.summary}
          </p>
          <div className={styles.summaryFoot}>
            <p className={styles.footnote}>
              Analysis run {analysis.runNumber} · {analysis.modelName} {analysis.modelVersion}
            </p>
            {canRerun && (
              <RerunAnalysis
                meetingId={meeting.id}
                onStarted={(status) => onRerun(analysis.runNumber, status)}
              />
            )}
          </div>
        </div>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Approved tasks</h2>
          {approved.length === 0 ? (
            <p className={styles.muted}>No approved tasks yet.</p>
          ) : (
            <ul className={styles.list}>
              {approved.map((task) => {
                const badge = taskBadge(task.status)
                return (
                  <li key={task.id} className={styles.item}>
                    <div className={styles.itemMain}>
                      <bdi className={styles.itemTitle}>{task.title}</bdi>
                      <span className={styles.muted}>{task.ownerName}</span>
                    </div>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      {recording.status !== 'READY' && (
        <ProcessingStatus recordingId={recording.id} canManage={isOrganizer} onReady={onReady} />
      )}
      {rerunFailed && (
        <Notice tone="warning">
          The analysis could not be run again, so the previous analysis is shown. Try again later.
        </Notice>
      )}
      <Tabs
        label="Meeting record"
        idPrefix="record"
        value={tab}
        onChange={selectTab}
        tabs={[
          { id: 'summary', label: 'Summary' },
          { id: 'decisions', label: 'Decisions', count: analysis?.decisions.length },
          { id: 'risks', label: 'Risks', count: analysis?.risks.length },
          { id: 'transcript', label: 'Transcript' },
          { id: 'tasks', label: 'Tasks', count: record.data ? shownTasks.length : undefined },
        ]}
      />
      <div role="tabpanel" id={panelId('record', tab)} aria-labelledby={tabId('record', tab)}>
        {panel}
      </div>
    </>
  )
}

/** SC-07 Meeting record (UC-16): summary, decisions, risks, transcript and tasks. */
export default function MeetingRecordPage() {
  const { meetingId = '' } = useParams()
  const { user } = useCurrentUser()
  const loadMeeting = useCallback(() => getMeeting(meetingId), [meetingId])
  const meeting = useAsync(loadMeeting)
  const [rerunFrom, setRerunFrom] = useState<number | null>(null)

  /** The analysis runs again: show its progress until the meeting is Ready. */
  function startRerun(fromRun: number, next: RecordingStatusResponse) {
    setRerunFrom(fromRun)
    meeting.setData((current) => {
      const m = current!
      return { ...m, recording: m.recording && { ...m.recording, status: next.status } }
    })
  }

  if (!user) return null
  const m = meeting.data

  if (meeting.error) {
    return (
      <div className={styles.page}>
        <LoadError
          error={meeting.error}
          fallback="Could not load the meeting. Try again in a moment."
        />
        <Link to="/meetings">Back to meetings</Link>
      </div>
    )
  }
  if (!m) {
    return (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  }

  const { isOrganizer } = relationTo(m, user.id)
  const status = m.recording ? processingLabel(m) : meetingBadge(m.status)
  // While mapping is due, the processing status links to it; once Ready the
  // organizer can still correct it, and the analysis runs again (UC-11 1.a).
  const canMapSpeakers =
    isOrganizer && m.recording?.source === 'UPLOAD' && m.recording.status === 'READY'
  const people = [m.organizer, ...m.participants.filter((p) => p.id !== m.organizer.id)]

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerMain}>
          <p className={styles.eyebrow}>Meeting record · {formatMeetingDate(m.scheduledStart)}</p>
          <h1 className={styles.title} dir="auto">
            {m.title}
          </h1>
          <div className={styles.meta}>
            <span>Organizer: {m.organizer.name}</span>
            <AvatarStack names={people.map((p) => p.name)} size={26} />
            <span>{people.length} participants</span>
            <Badge tone="neutral">{LANGUAGE_LABELS[m.language]}</Badge>
            {m.recording && (
              <span>{m.recording.source === 'LIVE' ? 'Live meeting' : 'Uploaded recording'}</span>
            )}
          </div>
        </div>
        <div className={styles.headerActions}>
          <Badge tone={status.tone}>{status.label}</Badge>
          {canMapSpeakers && (
            <Link className={styles.secondaryLink} to={`/meetings/${m.id}/speakers`}>
              Map speakers
            </Link>
          )}
        </div>
      </header>

      {m.recording ? (
        // A new processing status loads the record again (e.g. the new analysis).
        <RecordBody
          key={m.recording.status}
          meeting={m}
          userId={user.id}
          rerunFrom={rerunFrom}
          onRerun={startRerun}
          onReady={meeting.reload}
        />
      ) : (
        <NotReady meeting={m} />
      )}
    </div>
  )
}
