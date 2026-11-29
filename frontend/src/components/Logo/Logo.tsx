interface LogoProps {
  size?: number
}

/** The OMIS mark from the wireframes: sound bars, the last one in saffron. */
export default function Logo({ size = 30 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      <rect width="30" height="30" rx="8" fill="var(--color-primary)" />
      <rect x="6" y="12" width="3" height="6" rx="1.5" fill="var(--color-primary-contrast)" />
      <rect x="11" y="8" width="3" height="14" rx="1.5" fill="var(--color-primary-contrast)" />
      <rect x="16" y="5" width="3" height="20" rx="1.5" fill="var(--color-primary-contrast)" />
      <rect x="21" y="10" width="3" height="10" rx="1.5" fill="var(--color-accent)" />
    </svg>
  )
}
