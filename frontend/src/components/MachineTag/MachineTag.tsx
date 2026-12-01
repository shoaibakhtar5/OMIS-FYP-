import styles from './MachineTag.module.css'

/**
 * The visible "AI-generated" label required by UI-04 on content the
 * language model produced (summary, decisions, risks, suggested tasks and
 * owners) until a person has reviewed it.
 */
export default function MachineTag() {
  return (
    <span
      className={styles.tag}
      title="Produced by the language model from the recording. Check it against the transcript."
    >
      AI-generated
    </span>
  )
}
