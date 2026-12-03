import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { completeUpload, createUpload, uploadChunk } from '../../api/meetings'
import { userDirectory } from '../../api/users'
import Button from '../../components/Button/Button'
import Checkbox from '../../components/Checkbox/Checkbox'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import ParticipantPicker from '../../components/ParticipantPicker/ParticipantPicker'
import ProcessingStatus from '../../components/ProcessingStatus/ProcessingStatus'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import Textarea from '../../components/Textarea/Textarea'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { Icon } from '../../layouts/icons'
import { karachiToIso, recordingNoticeText } from '../../lib/meetings'
import {
  checkDuration,
  checkRecordingFile,
  formatBytes,
  formatDuration,
  readDuration,
} from '../../lib/recordingFile'
import { todayKarachi } from '../../lib/tasks'
import {
  focusFirstInvalid,
  hasErrors,
  validateUploadDetails,
  type FormErrors,
  type UploadDetailsForm,
} from '../../lib/validation'
import {
  ROLE_LABELS,
  type DirectoryEntry,
  type RecordingStatusResponse,
  type TranscriptLanguage,
  type UploadSession,
} from '../../types'
import styles from './meetings.module.css'

const ACCEPT = '.mp3,.wav,.m4a,.ogg,.webm,audio/*'

const LANGUAGES = [
  { value: 'en' as const, label: 'English' },
  { value: 'ur' as const, label: 'اردو', lang: 'ur' },
  { value: 'mixed' as const, label: 'Mixed' },
]

type Phase = 'choose' | 'uploading' | 'failed'

interface UploadFormProps {
  /** The uploader, who becomes the meeting's organizer. */
  organizerId: string
  directory: DirectoryEntry[]
  onUploaded: (status: RecordingStatusResponse) => void
}

/**
 * The meeting held outside OMIS, consent, file choice and the chunked
 * upload with a progress bar (UC-10). The server creates the meeting record
 * when the upload completes.
 */
function UploadForm({ organizerId, directory, onUploaded }: UploadFormProps) {
  const { user } = useCurrentUser()
  const [details, setDetails] = useState<UploadDetailsForm>({
    title: '',
    date: todayKarachi(),
    time: '',
    agenda: '',
  })
  const [detailErrors, setDetailErrors] = useState<FormErrors<keyof UploadDetailsForm>>({})
  const [language, setLanguage] = useState<TranscriptLanguage>('en')
  const [participantIds, setParticipantIds] = useState<string[]>([])
  const [consent, setConsent] = useState(false)
  const [consentError, setConsentError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState('')
  const [duration, setDuration] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const [phase, setPhase] = useState<Phase>('choose')
  const [uploadError, setUploadError] = useState('')
  // Kept after a failure so Retry carries on from the last part sent.
  const [session, setSession] = useState<UploadSession | null>(null)
  const [sent, setSent] = useState(0)

  const formRef = useRef<HTMLFormElement>(null)
  const mounted = useRef(true)
  const pickCount = useRef(0)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const people = directory
    .filter((person) => person.id !== organizerId)
    .map((person) => ({ id: person.id, name: person.name, detail: ROLE_LABELS[person.role] }))
  const heldIso = details.date && details.time ? karachiToIso(details.date, details.time) : null
  // Once the server has the details (a session exists), they can no longer change.
  const locked = phase === 'uploading' || session !== null

  function updateDetail(field: keyof UploadDetailsForm, value: string) {
    setDetails((current) => ({ ...current, [field]: value }))
    if (detailErrors[field]) setDetailErrors((current) => ({ ...current, [field]: undefined }))
  }

  function pick(next: File | undefined) {
    if (!next || phase === 'uploading') return
    setFile(next)
    setDuration(null)
    setSession(null)
    setSent(0)
    setPhase('choose')
    setUploadError('')
    const check = checkRecordingFile(next)
    setFileError(check.ok ? '' : check.error)
    if (!check.ok) return
    // The length is read in the background; the server checks it again.
    const pickId = ++pickCount.current
    void readDuration(next).then((seconds) => {
      if (!mounted.current || pickId !== pickCount.current) return
      setDuration(seconds)
      setFileError(checkDuration(seconds) ?? '')
    })
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    pick(event.dataTransfer.files[0])
  }

  async function upload() {
    // A retry carries on with the same session, so the details are not checked again.
    if (!session) {
      const found = validateUploadDetails(details, heldIso)
      setDetailErrors(found)
      if (hasErrors(found)) {
        if (formRef.current) focusFirstInvalid(formRef.current)
        return
      }
    }
    const missingFile = !file ? 'Choose a recording file.' : ''
    const missingConsent = consent
      ? ''
      : 'Confirm that all participants were told about the recording.'
    if (!fileError) setFileError(missingFile)
    setConsentError(missingConsent)
    if (!file || !heldIso || fileError || missingFile || missingConsent) return
    const check = checkRecordingFile(file)
    if (!check.ok) return

    setPhase('uploading')
    setUploadError('')
    try {
      let current = session
      if (!current) {
        current = await createUpload({
          title: details.title.trim(),
          heldAt: heldIso,
          language,
          participantIds: [organizerId, ...participantIds],
          agenda: details.agenda.trim() || undefined,
          fileName: file.name,
          sizeBytes: file.size,
          format: check.format,
          consentConfirmed: consent,
        })
        if (!mounted.current) return
        setSession(current)
      }
      for (let n = sent; n < current.totalChunks; n++) {
        const start = n * current.chunkSizeBytes
        await uploadChunk(current.recordingId, n, file.slice(start, start + current.chunkSizeBytes))
        if (!mounted.current) return
        setSent(n + 1)
      }
      const status = await completeUpload(current.recordingId)
      if (mounted.current) onUploaded(status)
    } catch (error) {
      if (!mounted.current) return
      const code = error instanceof ApiRequestError ? error.code : ''
      const message =
        error instanceof ApiRequestError
          ? error.message
          : 'The upload stopped. Check your connection.'
      if (code === 'CONSENT_REQUIRED') {
        setConsentError(message)
        setPhase('choose')
      } else if (code === 'FUTURE_DATE') {
        setDetailErrors({ time: message })
        setPhase('choose')
      } else if (['UNSUPPORTED_FORMAT', 'FILE_TOO_LARGE', 'TOO_LONG'].includes(code)) {
        // The server refused the file itself (TOO_LONG comes after the last part,
        // and the parts are then deleted): the user must pick another file.
        setFileError(message)
        setPhase('choose')
      } else {
        setUploadError(message)
        setPhase('failed')
      }
    }
  }

  const total = session ? session.totalChunks : 0
  const sentBytes = file && session ? Math.min(sent * session.chunkSizeBytes, file.size) : 0
  const percent = file && session ? Math.round((sentBytes / file.size) * 100) : 0
  const showProgress = phase !== 'choose' && file !== null

  return (
    <div className={styles.uploadColumn}>
      <form
        ref={formRef}
        className={styles.card}
        aria-label="The meeting"
        noValidate
        onSubmit={(event) => event.preventDefault()}
      >
        <h2 className={styles.cardTitle}>The meeting</h2>
        <Input
          label="Title"
          value={details.title}
          error={detailErrors.title}
          disabled={locked}
          onChange={(event) => updateDetail('title', event.target.value)}
          autoFocus
        />
        <div className={styles.whenRow}>
          <Input
            label="Date"
            type="date"
            max={todayKarachi()}
            value={details.date}
            error={detailErrors.date}
            disabled={locked}
            onChange={(event) => updateDetail('date', event.target.value)}
          />
          <Input
            label="Started at"
            type="time"
            value={details.time}
            error={detailErrors.time}
            disabled={locked}
            onChange={(event) => updateDetail('time', event.target.value)}
          />
        </div>
        <p className={styles.fieldHint}>
          Pakistan time. The meeting must already have taken place.
        </p>
        <SegmentedControl
          label="Language of the meeting"
          options={LANGUAGES}
          value={language}
          onChange={setLanguage}
        />
        <ParticipantPicker
          label="Who took part (optional)"
          people={people}
          value={participantIds}
          onChange={setParticipantIds}
          hint="After transcription you match each voice to one of these people. Voices of people without an account stay Unknown."
          disabled={locked}
        />
        <Textarea
          label="Agenda (optional)"
          value={details.agenda}
          error={detailErrors.agenda}
          disabled={locked}
          onChange={(event) => updateDetail('agenda', event.target.value)}
          rows={2}
        />
      </form>

      <section className={styles.card} aria-label="Consent">
        <div>
          <Checkbox
            label="All participants have been told that this meeting is recorded"
            checked={consent}
            disabled={phase === 'uploading'}
            onChange={(event) => {
              setConsent(event.target.checked)
              if (event.target.checked) setConsentError('')
            }}
            aria-invalid={consentError ? true : undefined}
            aria-describedby="consent-hint"
          />
          <p id="consent-hint" className={styles.consentHint}>
            Required. Your organization's notice: “{recordingNoticeText(user)}” Your confirmation is
            stored with the recording.
          </p>
        </div>
        {consentError && (
          <p className={styles.fieldError} role="alert">
            {consentError}
          </p>
        )}
      </section>

      <section className={styles.card} aria-label="Recording">
        <div
          className={[
            styles.dropZone,
            dragging ? styles.dropActive : '',
            fileError ? styles.dropInvalid : '',
          ].join(' ')}
          onDragOver={(event) => {
            event.preventDefault()
            if (phase !== 'uploading') setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          data-testid="drop-zone"
        >
          <div className={styles.fileRow}>
            <span className={styles.fileIcon} aria-hidden="true">
              <Icon name="upload" size={22} />
            </span>
            <div className={styles.fileInfo}>
              {file ? (
                <>
                  <div className={styles.fileName}>{file.name}</div>
                  <div className={styles.muted}>
                    {formatBytes(file.size)}
                    {duration !== null && ` · ${formatDuration(duration)}`}
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.fileName}>Drag the recording here</div>
                  <div className={styles.muted}>or choose it from your computer</div>
                </>
              )}
            </div>
            {showProgress && <span className={styles.percent}>{percent}%</span>}
          </div>

          {showProgress && (
            <>
              <div
                className={styles.progress}
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
              >
                <div className={styles.progressFill} style={{ width: `${percent}%` }} />
              </div>
              <p className={styles.muted} aria-live="polite">
                {phase === 'uploading'
                  ? `Uploading… ${formatBytes(sentBytes)} of ${formatBytes(file.size)}`
                  : `Stopped after part ${sent} of ${total}.`}
              </p>
            </>
          )}

          {phase !== 'uploading' && (
            <label className={`${styles.buttonLinkSecondary} ${styles.chooseButton}`}>
              {file ? 'Choose another file' : 'Choose a file'}
              <input
                type="file"
                accept={ACCEPT}
                className="visually-hidden"
                aria-label="Recording file"
                onChange={(event) => {
                  pick(event.target.files?.[0])
                  event.target.value = ''
                }}
              />
            </label>
          )}
        </div>
        {fileError && (
          <p className={styles.fieldError} role="alert">
            {fileError}
          </p>
        )}
        <div className={styles.formats}>
          <span>MP3, WAV, M4A, OGG or WebM</span>
          <span aria-hidden="true">·</span>
          <span>Up to 500 MB and 3 hours</span>
        </div>
      </section>

      {uploadError && <Notice tone="danger">{uploadError}</Notice>}

      <Notice tone="info">
        For meetings held outside OMIS: phone calls, in-person meetings or other video tools.
        Meetings scheduled in OMIS are recorded in the meeting room instead. A recording is one
        mixed file, so the system separates the speakers; after transcription you match each voice
        to a participant.
      </Notice>

      <div className={styles.buttons}>
        <Button loading={phase === 'uploading'} onClick={() => void upload()}>
          {phase === 'failed' ? 'Retry upload' : 'Upload'}
        </Button>
        {phase !== 'uploading' && (
          <Link className={styles.buttonLinkSecondary} to="/meetings">
            Cancel
          </Link>
        )}
      </div>
    </div>
  )
}

/**
 * SC-06 Upload recording (UC-10): the recording of a meeting held outside
 * OMIS. The app creates the meeting record, transcribes and analyses it.
 * Meetings scheduled in OMIS are held live and recorded in the room.
 */
export default function UploadRecordingPage() {
  const { user } = useCurrentUser()
  const directory = useAsync(userDirectory)
  const [uploaded, setUploaded] = useState<RecordingStatusResponse | null>(null)

  if (!user) return null

  let body
  if (uploaded) {
    body = (
      <div className={styles.uploadColumn}>
        <Notice tone="success">
          The recording is uploaded and its meeting record is created. You can leave this page;
          processing carries on and you will get a notification when it needs you.
        </Notice>
        <ProcessingStatus recordingId={uploaded.recordingId} initial={uploaded} canManage />
        <div className={styles.buttons}>
          <Link className={styles.buttonLinkSecondary} to={`/meetings/${uploaded.meetingId}`}>
            Open the meeting record
          </Link>
        </div>
      </div>
    )
  } else if (directory.error) {
    body = <Notice tone="danger">Could not load your organization&apos;s users. Try again.</Notice>
  } else if (!directory.data) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else {
    body = <UploadForm organizerId={user.id} directory={directory.data} onUploaded={setUploaded} />
  }

  return (
    <div className={styles.page}>
      <PageHeader eyebrow="Meetings held outside OMIS" title="Upload a recording" />
      {body}
    </div>
  )
}
