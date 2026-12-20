import { useId } from 'react'

interface LogoProps {
  size?: number
}

/** The OMIS mark: sound bars in a green gradient, the tallest touched with gold. */
export default function Logo({ size = 30 }: LogoProps) {
  // Each logo on the page needs its own gradient id.
  const id = useId()
  const green = `${id}-green`
  const gold = `${id}-gold`
  const bars = [
    { x: 1, h: 6 },
    { x: 6.5, h: 14 },
    { x: 12, h: 24, gold: true },
    { x: 17.5, h: 14 },
    { x: 23, h: 9 },
  ]
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <defs>
        <linearGradient id={green} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--logo-light)' }} />
          <stop offset="1" style={{ stopColor: 'var(--logo-dark)' }} />
        </linearGradient>
        <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--logo-gold)' }} />
          <stop offset="1" style={{ stopColor: 'var(--logo-dark)' }} />
        </linearGradient>
      </defs>
      {bars.map((bar) => (
        <rect
          key={bar.x}
          x={bar.x}
          y={14 - bar.h / 2}
          width="4"
          height={bar.h}
          rx="2"
          fill={`url(#${bar.gold ? gold : green})`}
        />
      ))}
    </svg>
  )
}
