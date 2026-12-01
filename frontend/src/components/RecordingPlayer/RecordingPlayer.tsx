import { useCallback, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { ApiRequestError } from '../../api/errors'
import { getPlaybackUrl } from '../../api/meetings'
import { useAsync } from '../../hooks/useAsync'
import Notice from '../Notice/Notice'
import styles from './RecordingPlayer.module.css'

/** What other parts of a page can ask the player to do. */
export interface PlayerHandle {
  /** Jump to this point of the recording (milliseconds) and play. */
  playFrom: (ms: number) => void
}

interface RecordingPlayerProps {
  recordingId: string
  /** Names the player for screen readers, e.g. "Meeting recording". */
  label?: string
  ref?: Ref<PlayerHandle>
}

/**
 * Audio player for a meeting recording (SC-07). The link comes from EP-23
 * and is only valid for a few minutes, so when the browser cannot load it
 * the link is fetched again, once.
 */
export default function RecordingPlayer({
  recordingId,
  label = 'Meeting recording',
  ref,
}: RecordingPlayerProps) {
  const audio = useRef<HTMLAudioElement>(null)
  const load = useCallback(() => getPlaybackUrl(recordingId), [recordingId])
  const link = useAsync(load)
  const [retried, setRetried] = useState(false)
  const [broken, setBroken] = useState(false)

  useImperativeHandle(ref, () => ({
    playFrom(ms: number) {
      const element = audio.current
      if (!element) return
      element.currentTime = ms / 1000
      // Browsers may refuse to play before the user has interacted; that is fine.
      void element.play()?.catch(() => undefined)
    },
  }))

  function onLoadError() {
    if (retried) {
      setBroken(true)
    } else {
      setRetried(true)
      link.reload()
    }
  }

  if (link.error) {
    return (
      <Notice tone="warning">
        {link.error instanceof ApiRequestError
          ? link.error.message
          : 'The recording cannot be played right now.'}
      </Notice>
    )
  }
  if (broken) {
    return (
      <Notice tone="warning">
        The recording cannot be played right now. Reload the page to try again.
      </Notice>
    )
  }

  return (
    <div className={styles.player}>
      <audio
        ref={audio}
        className={styles.audio}
        controls
        preload="metadata"
        src={link.data?.url}
        aria-label={label}
        onError={link.data ? onLoadError : undefined}
      />
    </div>
  )
}
