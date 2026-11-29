import {
  MAX_RECORDING_SECONDS,
  MAX_UPLOAD_BYTES,
  RECORDING_FORMATS,
  type RecordingFormat,
} from '../types'

/*
  Checks for an uploaded recording (FR-MM-07): MP3, WAV, M4A, OGG or WebM,
  up to 500 MB and three hours. The server checks the same rules again.
*/

export type FileCheck = { ok: true; format: RecordingFormat } | { ok: false; error: string }

/** The format comes from the file extension, e.g. "call.M4A" -> "m4a". */
export function recordingFormat(fileName: string): RecordingFormat | null {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? ''
  return (RECORDING_FORMATS as readonly string[]).includes(extension)
    ? (extension as RecordingFormat)
    : null
}

export function checkRecordingFile(file: { name: string; size: number }): FileCheck {
  const format = recordingFormat(file.name)
  if (!format) return { ok: false, error: 'Use an MP3, WAV, M4A, OGG or WebM file.' }
  if (file.size === 0) return { ok: false, error: 'This file is empty.' }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: `The file is ${formatBytes(file.size)}. The limit is 500 MB.` }
  }
  return { ok: true, format }
}

/** Duration in seconds, or null when the browser cannot tell. */
export function checkDuration(seconds: number | null): string | null {
  if (seconds !== null && seconds > MAX_RECORDING_SECONDS) {
    return `The recording is ${formatDuration(seconds)} long. The limit is 3 hours.`
  }
  return null
}

/** "212 MB", "740 KB". */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 KB'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1) return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** "1 h 08 min", "45 min". */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours} h ${String(rest).padStart(2, '0')} min` : `${minutes} min`
}

/**
 * Reads the length of an audio file in the browser. Resolves to null when
 * the browser cannot read it (some WebM files, or tests without media).
 */
export function readDuration(file: Blob): Promise<number | null> {
  if (typeof URL.createObjectURL !== 'function') return Promise.resolve(null)
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    const timer = setTimeout(() => finish(null), 5000)
    function finish(seconds: number | null) {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : null)
    audio.onerror = () => finish(null)
    audio.src = url
  })
}
