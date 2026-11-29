import styles from './Avatar.module.css'
import { colorFor, initials } from './avatarUtils'

interface AvatarProps {
  name: string
  size?: number
}

/** Round badge with a person's initials. Decorative: the name is shown next to it. */
export default function Avatar({ name, size = 32 }: AvatarProps) {
  return (
    <span
      className={`${styles.avatar} ${styles[colorFor(name)]}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}
