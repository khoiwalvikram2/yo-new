import { useId, type ReactNode } from 'react'
import styles from './RadioCards.module.css'

export interface RadioCardOption<T extends string> {
  value: T
  title: string
  description?: string
  /** Decorative; the title carries the meaning. */
  icon?: ReactNode
}

export interface RadioCardsProps<T extends string> {
  label: string
  options: readonly RadioCardOption<T>[]
  value: T
  onChange: (value: T) => void
  name?: string
}

/** A radio group drawn as cards: a few options, each with a title and one line. Native radios, so the
 *  browser keeps the arrow-key behaviour. */
export function RadioCards<T extends string>({ label, options, value, onChange, name }: RadioCardsProps<T>) {
  const generatedName = useId()
  const groupName = name ?? generatedName
  return (
    <div className={styles.cards} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label className={styles.card} key={option.value}>
          <input
            className={styles.input}
            type="radio"
            name={groupName}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.icon ? (
            <span className={styles.icon} aria-hidden="true">
              {option.icon}
            </span>
          ) : null}
          <span className={styles.title}>{option.title}</span>
          {option.description ? <span className={styles.description}>{option.description}</span> : null}
          <span className={styles.tick} aria-hidden="true" />
        </label>
      ))}
    </div>
  )
}
