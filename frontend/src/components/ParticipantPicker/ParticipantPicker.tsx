import { useId, useMemo, useState } from 'react'
import Avatar from '../Avatar/Avatar'
import styles from './ParticipantPicker.module.css'

export interface PickerPerson {
  id: string
  name: string
  /** Shown next to the name in the search results, e.g. the role. */
  detail?: string
}

interface ParticipantPickerProps {
  label: string
  /** Everyone who can be added (users of the organization). */
  people: PickerPerson[]
  value: string[]
  onChange: (ids: string[]) => void
  hint?: string
  error?: string
  disabled?: boolean
}

/**
 * Chips for the chosen people and a search box to add more (SC-05).
 * Results are buttons, so the picker works with the keyboard alone.
 */
export default function ParticipantPicker({
  label,
  people,
  value,
  onChange,
  hint,
  error,
  disabled = false,
}: ParticipantPickerProps) {
  const [query, setQuery] = useState('')
  const inputId = useId()
  const messageId = `${inputId}-message`
  const chosen = value
    .map((id) => people.find((p) => p.id === id))
    .filter((p): p is PickerPerson => !!p)

  const matches = useMemo(() => {
    const text = query.trim().toLowerCase()
    if (!text) return []
    return people
      .filter((p) => !value.includes(p.id) && p.name.toLowerCase().includes(text))
      .slice(0, 6)
  }, [people, value, query])

  function add(id: string) {
    onChange([...value, id])
    setQuery('')
  }

  return (
    <div className={styles.picker}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <ul className={styles.chips} aria-label="Chosen participants">
        {chosen.map((person) => (
          <li key={person.id} className={styles.chip}>
            <Avatar name={person.name} size={24} />
            {person.name}
            {!disabled && (
              <button
                type="button"
                className={styles.remove}
                onClick={() => onChange(value.filter((id) => id !== person.id))}
                aria-label={`Remove ${person.name}`}
              >
                ×
              </button>
            )}
          </li>
        ))}
        {!disabled && (
          <li className={styles.searchItem}>
            <input
              id={inputId}
              className={`${styles.search} ${error ? styles.invalid : ''}`}
              placeholder="Add a person…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-describedby={hint || error ? messageId : undefined}
              aria-invalid={error ? true : undefined}
              autoComplete="off"
            />
          </li>
        )}
      </ul>
      {matches.length > 0 && (
        <ul className={styles.results} aria-label="Matching people">
          {matches.map((person) => (
            <li key={person.id}>
              <button type="button" className={styles.result} onClick={() => add(person.id)}>
                <Avatar name={person.name} size={24} />
                <span>{person.name}</span>
                {person.detail && <span className={styles.detail}>{person.detail}</span>}
                <span className="visually-hidden"> (add)</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && matches.length === 0 && (
        <p className={styles.hint}>No one in your organization matches “{query.trim()}”.</p>
      )}
      {(error || hint) && (
        <span id={messageId} className={error ? styles.error : styles.hint}>
          {error ?? hint}
        </span>
      )}
    </div>
  )
}
