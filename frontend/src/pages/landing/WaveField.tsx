import { useEffect, useRef } from 'react'

/**
 * Flowing bundles of thin lines, like the OMIS wave artwork, drawn on a canvas.
 *
 * Each bundle is a set of sine waves that share a shape but are shifted a little,
 * so together they look like a silk ribbon. Moving the phase with time makes the
 * ribbon flow. One bright gold line runs through the middle.
 *
 * The animation stops while the canvas is off screen or the tab is hidden, and
 * only one still frame is drawn when the user asked for reduced motion.
 */

interface Bundle {
  y: number // centre line, as a share of the height
  amplitude: number // wave height, as a share of the height
  frequency: number // waves across the width
  speed: number // how fast the phase moves
  lines: number
  spread: number // distance between the first and last line, share of height
  color: string // r, g, b
  alpha: number
}

const BUNDLES: Bundle[] = [
  {
    y: 0.62,
    amplitude: 0.16,
    frequency: 1.1,
    speed: 0.18,
    lines: 34,
    spread: 0.18,
    color: '63, 207, 134',
    alpha: 0.16,
  },
  {
    y: 0.55,
    amplitude: 0.22,
    frequency: 0.8,
    speed: -0.12,
    lines: 26,
    spread: 0.26,
    color: '126, 240, 180',
    alpha: 0.09,
  },
  {
    y: 0.7,
    amplitude: 0.1,
    frequency: 1.6,
    speed: 0.25,
    lines: 18,
    spread: 0.1,
    color: '246, 221, 148',
    alpha: 0.08,
  },
]

/** The y position of one line of a bundle at x (0..1) and time t (seconds). */
function waveY(bundle: Bundle, share: number, x: number, t: number): number {
  const phase = x * bundle.frequency * Math.PI * 2 + t * bundle.speed * Math.PI * 2
  // Lines in the middle of the bundle swing a little more than the edges.
  const swell = 0.6 + 0.4 * Math.sin(share * Math.PI)
  return (
    bundle.y +
    Math.sin(phase + share * 1.4) * bundle.amplitude * swell +
    Math.sin(phase * 0.5 - t * 0.3) * bundle.amplitude * 0.35 +
    (share - 0.5) * bundle.spread
  )
}

function draw(ctx: CanvasRenderingContext2D, width: number, height: number, t: number) {
  ctx.clearRect(0, 0, width, height)
  const step = Math.max(6, width / 160)

  for (const bundle of BUNDLES) {
    for (let i = 0; i < bundle.lines; i++) {
      const share = i / (bundle.lines - 1)
      ctx.beginPath()
      for (let x = 0; x <= width + step; x += step) {
        const y = waveY(bundle, share, x / width, t) * height
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = `rgba(${bundle.color}, ${bundle.alpha * (0.5 + 0.5 * Math.sin(share * Math.PI))})`
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }

  // The bright gold line with a soft glow, following the first bundle's centre.
  const gradient = ctx.createLinearGradient(0, 0, width, 0)
  gradient.addColorStop(0, 'rgba(246, 221, 148, 0)')
  gradient.addColorStop(0.45, 'rgba(255, 244, 210, 0.95)')
  gradient.addColorStop(1, 'rgba(246, 221, 148, 0)')
  ctx.beginPath()
  for (let x = 0; x <= width + step; x += step) {
    const y = waveY(BUNDLES[0], 0.5, x / width, t) * height
    if (x === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = gradient
  ctx.lineWidth = 2
  ctx.shadowColor = 'rgba(246, 221, 148, 0.8)'
  ctx.shadowBlur = 18
  ctx.stroke()
  ctx.shadowBlur = 0
}

export default function WaveField({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return // no canvas support (for example in tests)

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let width = 0
    let height = 0
    let frame = 0
    let visible = true
    const start = performance.now()

    // Match the canvas to its size on screen, sharp on high-density screens.
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = width * ratio
      canvas.height = height * ratio
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      draw(ctx, width, height, (performance.now() - start) / 1000)
    }

    const tick = (now: number) => {
      draw(ctx, width, height, (now - start) / 1000)
      frame = requestAnimationFrame(tick)
    }
    const play = () => {
      if (!reduceMotion && visible && !document.hidden && !frame) {
        frame = requestAnimationFrame(tick)
      }
    }
    const pause = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }

    resize()
    play()

    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    const onScreen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) play()
      else pause()
    })
    onScreen.observe(canvas)
    const onVisibility = () => (document.hidden ? pause() : play())
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      pause()
      observer.disconnect()
      onScreen.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
