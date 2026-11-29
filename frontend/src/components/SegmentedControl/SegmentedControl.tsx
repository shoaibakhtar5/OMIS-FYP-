import { useId } from 'react'
import styles from './SegmentedControl.module.css'

export interface Segment<Value extends string> {
  value: Value
  label: string
  /** Language of the label, e.g. "ur" for اردو, so it is read and shown correctly. */
  lang?: string
}

interface SegmentedControlProps<Value extends string> {
  label: string
  options: Segment<Value>[]
  value: Value
  onChange: (value: Value) => void
}

/**
 * A row of joined buttons where exactly one is chosen (a radio group),
 * e.g. the default meeting language.
 */
export default function SegmentedControl<Value extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedControlProps<Value>) {
  const name = useId()
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{label}</legend>
      <div className={styles.segments}>
        {options.map((option) => (
          <label
            key={option.value}
            className={`${styles.segment} ${option.value === value ? styles.selected : ''}`}
          >
            <input
              type="radio"
              className="visually-hidden"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span lang={option.lang}>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
