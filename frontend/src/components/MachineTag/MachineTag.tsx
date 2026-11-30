import styles from './MachineTag.module.css'

/**
 * Marks content the system produced from the recording (summary, decisions,
 * risks, suggested tasks), so people know to check it (UI-04).
 */
export default function MachineTag() {
  return (
    <span
      className={styles.tag}
      title="Produced automatically from the recording. Check it against the transcript."
    >
      Automatic
    </span>
  )
}
