/** Small line icons for the points under the greeting on the sign-in screens. */

const iconProps = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

/** A microphone: meetings held live or uploaded. */
export function MicIcon() {
  return (
    <svg {...iconProps}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  )
}

/** Two scripts side by side: English, Urdu or both. */
export function LanguageIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 5h10M9 3v2M6 5c0 4 3 7 7 8M12 5c-1 4-4 7-8 8M13 21l4-9 4 9M14.5 18h5" />
    </svg>
  )
}

/** A person with a check mark: tasks are approved by a person. */
export function ReviewIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21c0-4 3-6 7-6M15 17l2 2 4-4" />
    </svg>
  )
}
