import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { listMeetings } from '../../api/meetings'
import AvatarStack from '../../components/AvatarStack/AvatarStack'
import Badge from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Pagination from '../../components/Pagination/Pagination'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import Select from '../../components/Select/Select'
import Table, { type TableColumn } from '../../components/Table/Table'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useStatusPolling } from '../../hooks/useStatusPolling'
import {
  formatMeetingDate,
  meetingBadge,
  monthKey,
  monthRange,
  processingLabel,
  relationTo,
} from '../../lib/meetings'
import {
  MANAGER_ROLES,
  MEETING_STATUS_LABELS,
  ROLE_LABELS,
  type Meeting,
  type MeetingStatus,
} from '../../types'
import { stopsPolling } from '../../lib/processing'
import CancelMeetingDialog from './CancelMeetingDialog'
import MeetingCalendar from './MeetingCalendar'
import { meetingLink } from './meetingLinks'
import styles from './meetings.module.css'

const STATUS_OPTIONS = (Object.keys(MEETING_STATUS_LABELS) as MeetingStatus[]).map((status) => ({
  value: status,
  label: MEETING_STATUS_LABELS[status],
}))

type View = 'table' | 'calendar'

/** Meetings per page in the table (UI-11). */
const PAGE_SIZE = 20
/** The calendar shows one month; it fetches all of that month's meetings. */
const MONTH_LIMIT = 200

/** SC-04 Meeting list, as a table or a month calendar. */
export default function MeetingsPage() {
  const { user } = useCurrentUser()
  const { showToast } = useToast()
  const [cancelling, setCancelling] = useState<Meeting | null>(null)
  const [view, setView] = useState<View>('table')
  const [search, setSearch] = useState('')
  /** The search text sent to the server, 300 ms after typing stops. */
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  /** "YYYY-MM", or "" for all dates. */
  const [month, setMonth] = useState('')
  const [calendarMonth, setCalendarMonth] = useState(() => monthKey(new Date()))
  const [page, setPage] = useState(1)

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  // The server filters and pages the list (EP-14), newest first.
  const load = useCallback(() => {
    const filters = { q: query || undefined, status: (status || undefined) as MeetingStatus }
    if (view === 'calendar') {
      return listMeetings({ ...filters, ...monthRange(calendarMonth), pageSize: MONTH_LIMIT })
    }
    return listMeetings({
      ...filters,
      ...(month ? monthRange(month) : {}),
      page,
      pageSize: PAGE_SIZE,
    })
  }, [query, status, month, calendarMonth, view, page])
  const meetings = useAsync(load)

  const canSchedule = !!user && MANAGER_ROLES.includes(user.role)
  const visible = meetings.data?.items ?? []

  // Processing badges follow the recording status by polling EP-20 (SC-04).
  const processing = visible
    .filter((m) => m.recording && !stopsPolling(m.recording.status))
    .map((m) => m.recording!.id)
  useStatusPolling(processing, (next) =>
    meetings.setData((page) => ({
      ...page!,
      items: page!.items.map((m) =>
        m.recording?.id === next.recordingId
          ? {
              ...m,
              recording: { ...m.recording, status: next.status, failedStage: next.failedStage },
            }
          : m,
      ),
    })),
  )

  /** Role-based actions: only the organizer hosts, uploads and maps speakers. */
  function actionsFor(meeting: Meeting) {
    const { isOrganizer, isInvited } = relationTo(meeting, user?.id ?? '')
    const recording = meeting.recording
    const actions = []

    if (meeting.status === 'IN_PROGRESS' && isInvited) {
      actions.push(
        <Link key="join" className={styles.primaryLink} to={`/meetings/${meeting.id}/join`}>
          Join
        </Link>,
      )
    }
    if (meeting.status === 'SCHEDULED' && isOrganizer) {
      // UC-09: the host starts the meeting from the device check.
      actions.push(
        <Link
          key="start"
          className={styles.primaryLink}
          to={`/meetings/${meeting.id}/join`}
          aria-label={`Start ${meeting.title}`}
        >
          Start
        </Link>,
        <Link
          key="edit"
          className={styles.secondaryLink}
          to={`/meetings/${meeting.id}/edit`}
          aria-label={`Edit ${meeting.title}`}
        >
          Edit
        </Link>,
      )
    }
    if (
      isOrganizer &&
      !recording &&
      (meeting.status === 'SCHEDULED' || meeting.status === 'ENDED')
    ) {
      actions.push(
        <Link
          key="upload"
          className={styles.secondaryLink}
          to={`/meetings/${meeting.id}/upload`}
          aria-label={`Upload a recording for ${meeting.title}`}
        >
          Upload
        </Link>,
      )
    }
    if (recording?.status === 'AWAITING_SPEAKER_MAPPING' && isOrganizer) {
      actions.push(
        <Link key="map" className={styles.secondaryLink} to={`/meetings/${meeting.id}/speakers`}>
          Map speakers
        </Link>,
      )
    }
    if (recording) {
      actions.push(
        <Link key="open" className={styles.textLink} to={meetingLink(meeting)}>
          Open
        </Link>,
      )
    }
    // Only the organizer sees Cancel; a live or ended meeting explains why it cannot be.
    if (isOrganizer && meeting.status !== 'CANCELLED') {
      actions.push(
        <Button
          key="cancel"
          size="sm"
          variant="ghost"
          className={styles.dangerText}
          onClick={() => setCancelling(meeting)}
          aria-label={`Cancel ${meeting.title}`}
        >
          Cancel
        </Button>,
      )
    }
    return <div className={styles.rowActions}>{actions}</div>
  }

  const columns: TableColumn<Meeting>[] = [
    {
      key: 'title',
      header: 'Title',
      render: (m) => (
        <div>
          <Link to={meetingLink(m)} className={styles.titleLink}>
            {m.title}
          </Link>
          {m.recording?.source === 'UPLOAD' && <span className={styles.sourceTag}>Upload</span>}
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      render: (m) => <span className={styles.nowrap}>{formatMeetingDate(m.scheduledStart)}</span>,
    },
    { key: 'organizer', header: 'Organizer', wideOnly: true, render: (m) => m.organizer.name },
    {
      key: 'participants',
      header: 'Participants',
      wideOnly: true,
      render: (m) => <AvatarStack names={m.participants.map((p) => p.name)} />,
    },
    {
      key: 'status',
      header: 'Meeting',
      render: (m) => {
        const badge = meetingBadge(m.status)
        return <Badge tone={badge.tone}>{badge.label}</Badge>
      },
    },
    {
      key: 'processing',
      header: 'Processing',
      render: (m) => {
        const label = processingLabel(m)
        return label.badge ? (
          <Badge tone={label.tone}>{label.label}</Badge>
        ) : (
          <span className={styles.muted}>{label.label}</span>
        )
      },
    },
    { key: 'actions', header: 'Actions', align: 'right', render: actionsFor },
  ]

  const filtersOn = !!(query || status || month)

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={user ? ROLE_LABELS[user.role] : undefined}
        title="Meetings"
        actions={
          canSchedule && (
            <Link className={styles.buttonLink} to="/meetings/new">
              + Schedule meeting
            </Link>
          )
        }
      />

      <div className={styles.toolbar}>
        <Input
          label="Search"
          type="search"
          placeholder="Search by title"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          label="Status"
          placeholder="All statuses"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value)
            setPage(1)
          }}
        />
        {view === 'table' && (
          <Input
            label="Month"
            type="month"
            value={month}
            onChange={(event) => {
              setMonth(event.target.value)
              setPage(1)
            }}
          />
        )}
        <SegmentedControl<View>
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'table', label: 'Table' },
            { value: 'calendar', label: 'Calendar' },
          ]}
        />
      </div>

      <section className={styles.card} aria-label="Meetings">
        {meetings.error ? (
          <Notice tone="danger">
            Could not load the meetings.{' '}
            <button type="button" className={styles.inlineButton} onClick={meetings.reload}>
              Try again
            </button>
          </Notice>
        ) : meetings.loading && !meetings.data ? (
          <p className={styles.muted} role="status">
            Loading meetings…
          </p>
        ) : visible.length === 0 && !filtersOn && view === 'table' ? (
          <div className={styles.empty}>
            <h2>No meetings yet</h2>
            <p>
              {canSchedule
                ? 'Schedule a meeting to hold it here, or to upload its recording afterwards.'
                : 'Meetings you are invited to will appear here.'}
            </p>
            {canSchedule && (
              <Link className={styles.buttonLink} to="/meetings/new">
                + Schedule meeting
              </Link>
            )}
          </div>
        ) : view === 'calendar' ? (
          <MeetingCalendar
            meetings={visible}
            month={calendarMonth}
            onMonthChange={setCalendarMonth}
          />
        ) : (
          <>
            <Table
              caption="Meetings, newest first"
              columns={columns}
              rows={visible}
              getRowKey={(m) => m.id}
              emptyMessage={filtersOn ? 'No meetings match these filters.' : 'No meetings to show.'}
            />
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={meetings.data?.total ?? 0}
              onChange={setPage}
              noun="meetings"
            />
          </>
        )}
      </section>

      {cancelling && user && (
        <CancelMeetingDialog
          meeting={cancelling}
          userId={user.id}
          onClose={() => setCancelling(null)}
          onCancelled={(updated) => {
            meetings.setData((page) =>
              page
                ? { ...page, items: page.items.map((m) => (m.id === updated.id ? updated : m)) }
                : page!,
            )
            setCancelling(null)
            showToast(`“${updated.title}” was cancelled.`, 'success')
          }}
        />
      )}
    </div>
  )
}
