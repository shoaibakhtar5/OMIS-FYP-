import { useId, type TextareaHTMLAttributes } from 'react'
import styles from '../Field/Field.module.css'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
  hint?: string
  error?: string
}

/** Multi-line text field, styled and labelled like Input. */
export default function Textarea({ label, hint, error, id, className, ...rest }: TextareaProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const messageId = `${fieldId}-message`
  const message = error ?? hint

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      <textarea
        id={fieldId}
        className={[styles.control, styles.textarea, error && styles.invalid, className]
          .filter(Boolean)
          .join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        // Urdu typed into the field runs right to left; English stays left to right.
        dir="auto"
        {...rest}
      />
      {message && (
        <span id={messageId} className={error ? styles.error : styles.hint}>
          {message}
        </span>
      )}
    </div>
  )
}
