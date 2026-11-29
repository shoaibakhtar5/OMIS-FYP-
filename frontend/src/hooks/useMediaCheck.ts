import { useEffect, useState } from 'react'
import { levelOf, mediaErrorMessage, mediaProblem, stopStream } from '../lib/media'

interface MicrophoneState {
  stream: MediaStream | null
  error: string
  devices: MediaDeviceInfo[]
}

/**
 * Opens the microphone (the chosen one, or the default when `deviceId` is
 * empty), lists the microphones and measures the input level. Everything is
 * stopped when the page closes or another microphone is chosen.
 */
export function useMicrophone(deviceId: string) {
  const problem = mediaProblem('microphone')
  const [state, setState] = useState<MicrophoneState>({ stream: null, error: '', devices: [] })
  const [level, setLevel] = useState(0)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (problem) return
    let active = true
    let stream: MediaStream | null = null
    let context: AudioContext | null = null
    let frame = 0

    navigator.mediaDevices
      .getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })
      .then(async (opened) => {
        if (!active) return stopStream(opened)
        stream = opened
        const all = await navigator.mediaDevices.enumerateDevices()
        if (!active) return
        setState({
          stream: opened,
          error: '',
          devices: all.filter((device) => device.kind === 'audioinput'),
        })

        // The level meter. Skipped where the browser has no Web Audio.
        if (typeof AudioContext === 'undefined') return
        context = new AudioContext()
        const analyser = context.createAnalyser()
        analyser.fftSize = 512
        context.createMediaStreamSource(opened).connect(analyser)
        const samples = new Uint8Array(analyser.fftSize)
        let shown = 0
        const tick = () => {
          analyser.getByteTimeDomainData(samples)
          const next = levelOf(samples)
          // Only re-render when the meter visibly changes.
          if (Math.abs(next - shown) > 0.04) {
            shown = next
            setLevel(next)
          }
          frame = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch((error: unknown) => {
        if (active) {
          setState((current) => ({
            ...current,
            stream: null,
            error: mediaErrorMessage(error, 'microphone'),
          }))
        }
      })

    return () => {
      active = false
      cancelAnimationFrame(frame)
      stopStream(stream)
      void context?.close()
    }
  }, [deviceId, attempt, problem])

  return {
    stream: state.stream,
    devices: state.devices,
    error: problem ?? state.error,
    level: state.stream ? level : 0,
    retry: () => setAttempt((n) => n + 1),
  }
}

/** Camera preview only: video is never recorded or sent before joining. */
export function useCamera(on: boolean) {
  const problem = mediaProblem('camera')
  const [state, setState] = useState<{ stream: MediaStream | null; error: string }>({
    stream: null,
    error: '',
  })

  useEffect(() => {
    if (!on || problem) return
    let active = true
    let stream: MediaStream | null = null
    navigator.mediaDevices
      .getUserMedia({ video: true })
      .then((opened) => {
        if (!active) return stopStream(opened)
        stream = opened
        setState({ stream: opened, error: '' })
      })
      .catch((error: unknown) => {
        if (active) setState({ stream: null, error: mediaErrorMessage(error, 'camera') })
      })
    return () => {
      active = false
      stopStream(stream)
    }
  }, [on, problem])

  return {
    stream: on ? state.stream : null,
    error: on ? (problem ?? state.error) : '',
  }
}
