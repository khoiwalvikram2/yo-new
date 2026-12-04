import { useContext, useId, type FocusEventHandler, type ReactNode } from 'react'
import clsx from 'clsx'
import { FormMarksContext } from './FormMarks'
import styles from './RadioGroup.module.css'

export type RadioValue = string | number | boolean

export interface RadioOption<T extends RadioValue> {
  value: T
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

export interface RadioGroupProps<T extends RadioValue> {
  label: ReactNode
  options: readonly RadioOption<T>[]
  value: T | null | undefined
  onChange: (value: T) => void
  name?: string
  id?: string
  onBlur?: FocusEventHandler<HTMLInputElement>
  orientation?: 'horizontal' | 'vertical'
  /** 'cards': each option is a card to choose, with its description inside (a scheme, a plan). @default 'default' */
  variant?: 'default' | 'segmented' | 'cards'
  help?: ReactNode
  error?: ReactNode
  required?: boolean
  disabled?: boolean
  hideLabel?: boolean
  className?: string
}

const nativeValue = (value: RadioValue): string => `${typeof value}:${String(value)}`

/**
 * A controlled, native radio group. The segmented and cards variants only change the presentation: they keep
 * the same inputs, name and browser keyboard behaviour as the default group.
 */
export function RadioGroup<T extends RadioValue>({
  label,
  options,
  value,
  onChange,
  name,
  id,
  onBlur,
  orientation = 'horizontal',
  variant = 'default',
  help,
  error,
  required = false,
  disabled = false,
  hideLabel = false,
  className,
}: RadioGroupProps<T>) {
  const generatedId = useId()
  const groupId = id ?? `radio-group-${generatedId}`
  const groupName = name ?? groupId
  const helpId = help !== undefined && help !== null ? `${groupId}-help` : undefined
  const errorId = error !== undefined && error !== null ? `${groupId}-error` : undefined
  // A form marks either its required fields (asterisk) or its optional ones (the word), as FieldShell does.
  const marks = useContext(FormMarksContext)
  const showOptional = marks === 'optional' && !required
  const optionalId = showOptional ? `${groupId}-optional` : undefined
  const groupDescription = [optionalId, helpId, errorId].filter(Boolean).join(' ') || undefined
  const hasError = error !== undefined && error !== null

  return (
    <fieldset
      className={clsx(styles.root, hasError && styles.invalid, disabled && styles.disabled, className)}
      aria-describedby={groupDescription}
      disabled={disabled}
    >
      <legend className={hideLabel ? styles.visuallyHidden : styles.legend}>
        {label}
        {required && marks === 'required' ? (
          <span className={styles.required} aria-hidden="true">
            *
          </span>
        ) : null}
        {required ? <span className={styles.visuallyHidden}>, required</span> : null}
        {showOptional ? <span className={styles.optional} id={optionalId} aria-hidden="true">Optional</span> : null}
      </legend>

      <span
        className={clsx(
          styles.options,
          orientation === 'vertical' && styles.vertical,
          variant === 'segmented' && styles.segmented,
          variant === 'cards' && styles.cards,
        )}
      >
        {options.map((option, index) => {
          const optionId = `${groupId}-option-${index}`
          const optionLabelId = `${optionId}-label`
          const descriptionId =
            option.description !== undefined && option.description !== null
              ? `${optionId}-description`
              : undefined
          const describedBy = [descriptionId, helpId, errorId].filter(Boolean).join(' ') || undefined
          const optionDisabled = disabled || option.disabled === true
          const checked = Object.is(option.value, value)

          return (
            <span className={styles.option} key={nativeValue(option.value)}>
              <input
                className={variant === 'segmented' ? styles.segmentedInput : variant === 'cards' ? styles.cardInput : styles.input}
                id={optionId}
                name={groupName}
                type="radio"
                value={String(option.value)}
                checked={checked}
                disabled={optionDisabled}
                required={required}
                aria-invalid={hasError ? true : undefined}
                aria-labelledby={optionLabelId}
                aria-describedby={describedBy}
                onBlur={onBlur}
                onChange={() => {
                  if (!optionDisabled) onChange(option.value)
                }}
              />
              <label className={variant === 'segmented' ? styles.segmentedLabel : variant === 'cards' ? styles.cardLabel : styles.optionCopy} htmlFor={optionId}>
                <span className={styles.optionLabel} id={optionLabelId}>{option.label}</span>
                {option.description !== undefined && option.description !== null ? (
                  <span className={styles.description} id={descriptionId}>
                    {option.description}
                  </span>
                ) : null}
              </label>
            </span>
          )
        })}
      </span>

      {help !== undefined && help !== null ? (
        <span className={styles.help} id={helpId}>
          {help}
        </span>
      ) : null}
      {error !== undefined && error !== null ? (
        <span className={styles.error} id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </fieldset>
  )
}
