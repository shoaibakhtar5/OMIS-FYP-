/*
  Browser microphone and camera checks for the device check screen (SC-15).
  The browser only allows media on HTTPS or localhost.
*/

export type MediaKind = 'microphone' | 'camera'

/** A reason the browser cannot use media at all, or null when it can. */
export function mediaProblem(kind: MediaKind): string | null {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return `The browser only allows the ${kind} on a secure page. Open OMIS over HTTPS.`
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return `This browser cannot use a ${kind}. Use a recent version of Chrome, Edge or Firefox.`
  }
  return null
}

/** A clear message for an error from getUserMedia. */
export function mediaErrorMessage(error: unknown, kind: MediaKind): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return `Access to the ${kind} is blocked. Allow it from the icon in the address bar, then try again.`
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `No ${kind} was found. Connect one and try again.`
    case 'NotReadableError':
    case 'AbortError':
      return `The ${kind} is in use by another app or cannot be read. Close the other app and try again.`
    default:
      return `Could not start the ${kind}. Try again.`
  }
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}

/** Loudness of audio samples (0 to 255, silence at 128) as a value from 0 to 1. */
export function levelOf(samples: Uint8Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const value of samples) {
    const x = (value - 128) / 128
    sum += x * x
  }
  // Speech is quiet in raw terms, so the level is scaled up to fill the meter.
  return Math.min(1, Math.sqrt(sum / samples.length) * 4)
}
