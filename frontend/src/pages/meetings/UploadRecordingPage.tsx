import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { Link, useParams } from 'react-router'
import { ApiRequestError } from '../../api/errors'
import { completeUpload, createUploadSession, getMeeting, uploadChunk } from '../../api/meetings'
import Button from '../../components/Button/Button'
import Checkbox from '../../components/Checkbox/Checkbox'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import ProcessingStatus from '../../components/ProcessingStatus/ProcessingStatus'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { Icon } from '../../layouts/icons'
import { formatMeetingDate } from '../../lib/meetings'
import {
  checkDuration,
  checkRecordingFile,
  formatBytes,
  formatDuration,
  readDuration,
} from '../../lib/recordingFile'
import type { Meeting, RecordingStatusResponse, UploadSession } from '../../types'
import styles from './meetings.module.css'

const ACCEPT = '.mp3,.wav,.m4a,.ogg,.webm,audio/*'

type Phase = 'choose' | 'uploading' | 'failed'

interface UploadFormProps {
  meeting: Meeting
  onUploaded: (status: RecordingStatusResponse) => void
}

/** Consent, file choice and the chunked upload with a progress bar (UC-10). */
function UploadForm({ meeting, onUploaded }: UploadFormProps) {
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

  const mounted = useRef(true)
  const pickCount = useRef(0)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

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
    const missingFile = !file ? 'Choose a recording file.' : ''
    const missingConsent = consent
      ? ''
      : 'Confirm that all participants were told about the recording.'
    if (!fileError) setFileError(missingFile)
    setConsentError(missingConsent)
    if (!file || fileError || missingFile || missingConsent) return
    const check = checkRecordingFile(file)
    if (!check.ok) return

    setPhase('uploading')
    setUploadError('')
    try {
      let current = session
      if (!current) {
        current = await createUploadSession(meeting.id, {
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
      } else if (code === 'UNSUPPORTED_FORMAT' || code === 'FILE_TOO_LARGE') {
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
            Required. Your confirmation is stored with the recording.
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
        A recording is one mixed file, so the system separates the speakers. After transcription you
        will match each voice to a participant.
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

/** SC-06 Upload a recording of a meeting held elsewhere (UC-10). */
export default function UploadRecordingPage() {
  const { meetingId = '' } = useParams()
  const { user } = useCurrentUser()
  const loadMeeting = useCallback(() => getMeeting(meetingId), [meetingId])
  const meeting = useAsync(loadMeeting)
  const [uploaded, setUploaded] = useState<RecordingStatusResponse | null>(null)

  if (!user) return null
  const m = meeting.data

  let body
  if (meeting.error) {
    body = (
      <Notice tone="danger">
        {meeting.error instanceof ApiRequestError
          ? meeting.error.message
          : 'Could not load the meeting. Try again in a moment.'}
      </Notice>
    )
  } else if (!m) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else if (m.organizer.id !== user.id) {
    body = (
      <Notice tone="danger">Only the organizer can upload a recording for this meeting.</Notice>
    )
  } else if (uploaded) {
    body = (
      <div className={styles.uploadColumn}>
        <Notice tone="success">
          The recording is uploaded. You can leave this page; processing carries on and you will get
          a notification when it needs you.
        </Notice>
        <ProcessingStatus recordingId={uploaded.recordingId} initial={uploaded} canManage />
      </div>
    )
  } else if (m.recording) {
    body = (
      <div className={styles.uploadColumn}>
        <Notice tone="info">This meeting already has a recording.</Notice>
        <ProcessingStatus recordingId={m.recording.id} canManage />
      </div>
    )
  } else if (m.status === 'IN_PROGRESS') {
    body = (
      <Notice tone="info">
        This meeting is live. Its audio is recorded in the meeting room, so there is nothing to
        upload.
      </Notice>
    )
  } else if (m.status === 'CANCELLED') {
    body = <Notice tone="info">This meeting was cancelled, so a recording cannot be added.</Notice>
  } else {
    body = <UploadForm meeting={m} onUploaded={setUploaded} />
  }

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={m ? `${m.title} · ${formatMeetingDate(m.scheduledStart)}` : 'Meetings'}
        title="Upload a recording"
      />
      {body}
    </div>
  )
}
