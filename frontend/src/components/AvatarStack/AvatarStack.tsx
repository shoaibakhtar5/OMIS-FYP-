import Avatar from '../Avatar/Avatar'
import styles from './AvatarStack.module.css'

interface AvatarStackProps {
  names: string[]
  /** How many avatars to show before "+N". */
  max?: number
  size?: number
}

/** Overlapping avatars for a group of people, with the names for screen readers. */
export default function AvatarStack({ names, max = 4, size = 28 }: AvatarStackProps) {
  const shown = names.slice(0, max)
  const extra = names.length - shown.length
  return (
    <span className={styles.stack} title={names.join(', ')}>
      {shown.map((name) => (
        <Avatar key={name} name={name} size={size} />
      ))}
      {extra > 0 && (
        <span className={styles.more} style={{ width: size, height: size }} aria-hidden="true">
          +{extra}
        </span>
      )}
      <span className="visually-hidden">{names.join(', ')}</span>
    </span>
  )
}
