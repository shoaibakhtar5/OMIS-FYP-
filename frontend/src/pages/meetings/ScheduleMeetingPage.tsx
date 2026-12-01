import { useCallback, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { getMeeting, scheduleMeeting, updateMeeting } from '../../api/meetings'
import { userDirectory } from '../../api/users'
import Button from '../../components/Button/Button'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import ParticipantPicker from '../../components/ParticipantPicker/ParticipantPicker'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import Select from '../../components/Select/Select'
import Textarea from '../../components/Textarea/Textarea'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { formatMeetingDate, isoToKarachi, karachiToIso } from '../../lib/meetings'
import {
  focusFirstInvalid,
  hasErrors,
  validateMeetingForm,
  type FormErrors,
  type MeetingForm,
} from '../../lib/validation'
import {
  ROLE_LABELS,
  type DirectoryEntry,
  type Meeting,
  type TranscriptLanguage,
} from '../../types'
import CancelMeetingDialog from './CancelMeetingDialog'
import JoinLinkCard from './JoinLinkCard'
import styles from './meetings.module.css'

const LENGTHS = [15, 30, 45, 60, 90, 120, 180].map((minutes) => ({
  value: String(minutes),
  label: minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes > 60 ? 's' : ''}`,
}))

const LANGUAGES = [
  { value: 'en' as const, label: 'English' },
  { value: 'ur' as const, label: 'اردو', lang: 'ur' },
  { value: 'mixed' as const, label: 'Mixed' },
]

function emptyForm(organizerId: string): MeetingForm {
  return {
    title: '',
    date: '',
    time: '',
    expectedMinutes: '45',
    agenda: '',
    participantIds: [organizerId],
  }
}

function formFrom(meeting: Meeting): MeetingForm {
  const { date, time } = isoToKarachi(meeting.scheduledStart)
  return {
    title: meeting.title,
    date,
    time,
    expectedMinutes: String(meeting.expectedMinutes),
    agenda: meeting.agenda,
    participantIds: meeting.participants.map((p) => p.id),
  }
}

interface MeetingFormCardProps {
  /** The meeting being edited, or null to schedule a new one. */
  meeting: Meeting | null
  directory: DirectoryEntry[]
  organizerId: string
  onSaved: (meeting: Meeting) => void
}

/** SC-05 form, shared by "schedule" and "edit". */
function MeetingFormCard({ meeting, directory, organizerId, onSaved }: MeetingFormCardProps) {
  const isEdit = meeting !== null
  // FR-MM-02: once started (or recorded) only title and agenda can change,
  // plus the participants of an uploaded recording.
  const started = isEdit && (meeting.status !== 'SCHEDULED' || meeting.recording !== null)
  const participantsLocked = started && meeting.recording?.source !== 'UPLOAD'

  const [form, setForm] = useState<MeetingForm>(() =>
    meeting ? formFrom(meeting) : emptyForm(organizerId),
  )
  const [language, setLanguage] = useState<TranscriptLanguage>(meeting?.language ?? 'en')
  const [errors, setErrors] = useState<FormErrors<keyof MeetingForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)

  const people = directory
    .filter((person) => person.id !== organizerId)
    .map((person) => ({ id: person.id, name: person.name, detail: ROLE_LABELS[person.role] }))

  function update<K extends keyof MeetingForm>(field: K, value: MeetingForm[K]) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError('')
    const startIso = form.date && form.time ? karachiToIso(form.date, form.time) : null
    const found = validateMeetingForm(form, startIso, { organizerId, checkPast: !started })
    setErrors(found)
    if (hasErrors(found) || !startIso) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }

    const participantIds = [organizerId, ...form.participantIds.filter((id) => id !== organizerId)]
    setSaving(true)
    try {
      const saved = !isEdit
        ? await scheduleMeeting({
            title: form.title.trim(),
            agenda: form.agenda.trim(),
            scheduledStart: startIso,
            expectedMinutes: Number(form.expectedMinutes),
            language,
            participantIds,
          })
        : await updateMeeting(
            meeting.id,
            started
              ? {
                  title: form.title.trim(),
                  agenda: form.agenda.trim(),
                  ...(participantsLocked ? {} : { participantIds }),
                }
              : {
                  title: form.title.trim(),
                  agenda: form.agenda.trim(),
                  scheduledStart: startIso,
                  expectedMinutes: Number(form.expectedMinutes),
                  language,
                  participantIds,
                },
          )
      onSaved(saved)
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'PAST_DATE') {
        setErrors({ time: error.message })
      } else if (error instanceof ApiRequestError && error.code === 'NO_PARTICIPANTS') {
        setErrors({ participantIds: error.message })
      } else {
        setSubmitError(
          error instanceof ApiRequestError
            ? error.message
            : 'Could not save the meeting. Try again.',
        )
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={`${styles.card} ${styles.formCard}`} onSubmit={handleSubmit} noValidate>
      {submitError && <Notice tone="danger">{submitError}</Notice>}
      {started && (
        <Notice tone="info">
          This meeting has already started, so only the title and agenda can change
          {participantsLocked ? '' : ', and the participants of the uploaded recording'}.
        </Notice>
      )}
      <Input
        label="Title"
        value={form.title}
        error={errors.title}
        onChange={(event) => update('title', event.target.value)}
        maxLength={200}
        autoFocus
      />
      <div className={styles.whenRow}>
        <Input
          label="Date"
          type="date"
          value={form.date}
          error={errors.date}
          onChange={(event) => update('date', event.target.value)}
          disabled={started}
        />
        <Input
          label="Start time"
          type="time"
          value={form.time}
          error={errors.time}
          onChange={(event) => update('time', event.target.value)}
          disabled={started}
        />
        <Select
          label="Expected length"
          options={LENGTHS}
          value={form.expectedMinutes}
          error={errors.expectedMinutes}
          onChange={(event) => update('expectedMinutes', event.target.value)}
          disabled={started}
        />
      </div>
      <p className={styles.fieldHint}>Date and time are in Pakistan time.</p>
      {started ? (
        <p className={styles.muted}>
          Language of the meeting: {LANGUAGES.find((l) => l.value === language)?.label}
        </p>
      ) : (
        <SegmentedControl
          label="Language of the meeting"
          options={LANGUAGES}
          value={language}
          onChange={setLanguage}
        />
      )}
      <Textarea
        label="Agenda (optional)"
        value={form.agenda}
        error={errors.agenda}
        onChange={(event) => update('agenda', event.target.value)}
      />
      <ParticipantPicker
        label="Participants"
        people={people}
        value={form.participantIds.filter((id) => id !== organizerId)}
        onChange={(ids) => update('participantIds', [organizerId, ...ids])}
        hint="Everyone must have an OMIS account. Guests cannot join."
        error={errors.participantIds}
        disabled={participantsLocked}
      />
      <div className={styles.buttons}>
        <Button type="submit" loading={saving}>
          {isEdit ? 'Save changes' : 'Schedule meeting'}
        </Button>
        <Link className={styles.buttonLinkSecondary} to="/meetings">
          Cancel
        </Link>
      </div>
    </form>
  )
}

/** SC-05 Schedule or edit a meeting (UC-07, UC-08). */
export default function ScheduleMeetingPage() {
  const { meetingId } = useParams()
  const { user } = useCurrentUser()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const directory = useAsync(userDirectory)
  const loadMeeting = useCallback(
    () => (meetingId ? getMeeting(meetingId) : Promise.resolve(null)),
    [meetingId],
  )
  const existing = useAsync(loadMeeting)
  const [scheduled, setScheduled] = useState<Meeting | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)

  if (!user) return null
  const isEdit = !!meetingId
  const loading = directory.loading || existing.loading

  let body
  if (directory.error || existing.error) {
    body = (
      <Notice tone="danger">
        {existing.error instanceof ApiRequestError
          ? existing.error.message
          : 'Could not load the form. Try again in a moment.'}
      </Notice>
    )
  } else if (loading && !scheduled) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (isEdit && existing.data && existing.data.organizer.id !== user.id) {
    body = <Notice tone="danger">Only the organizer of this meeting can edit it.</Notice>
  } else if (isEdit && existing.data?.status === 'CANCELLED') {
    body = <Notice tone="info">This meeting was cancelled, so it can no longer be edited.</Notice>
  } else if (scheduled) {
    body = (
      <section className={`${styles.card} ${styles.formCard}`} aria-label="Meeting scheduled">
        <Notice tone="success">
          “{scheduled.title}” is scheduled for {formatMeetingDate(scheduled.scheduledStart)}. The
          participants can see it in their meeting list.
        </Notice>
        <div className={styles.buttons}>
          <Link className={styles.buttonLink} to="/meetings">
            Go to meetings
          </Link>
          <Button variant="secondary" onClick={() => setScheduled(null)}>
            Schedule another
          </Button>
        </div>
      </section>
    )
  } else {
    body = (
      <MeetingFormCard
        key={existing.data?.id ?? 'new'}
        meeting={existing.data ?? null}
        directory={directory.data ?? []}
        organizerId={user.id}
        onSaved={(saved) => {
          if (isEdit) {
            showToast('Changes saved.', 'success')
            navigate('/meetings')
          } else {
            setScheduled(saved)
          }
        }}
      />
    )
  }

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow="Meetings"
        title={isEdit ? 'Edit meeting' : 'Schedule a meeting'}
        actions={
          isEdit &&
          existing.data &&
          existing.data.organizer.id === user.id &&
          existing.data.status !== 'CANCELLED' && (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>
              Cancel meeting
            </Button>
          )
        }
      />
      <div className={styles.scheduleGrid}>
        {body}
        <aside className={styles.sideColumn}>
          <JoinLinkCard meeting={scheduled ?? existing.data ?? null} />
          <Notice tone="warning">
            <strong>Recording notice.</strong> Each person is told that the meeting is recorded when
            they join. Audio is recorded on a separate track for each person. Video is not recorded.
          </Notice>
        </aside>
      </div>
      {cancelOpen && existing.data && (
        <CancelMeetingDialog
          meeting={existing.data}
          userId={user.id}
          onClose={() => setCancelOpen(false)}
          onCancelled={(updated) => {
            showToast(`“${updated.title}” was cancelled.`, 'success')
            navigate('/meetings')
          }}
        />
      )}
    </div>
  )
}
