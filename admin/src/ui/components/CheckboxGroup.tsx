import { useContext, useId, type FocusEventHandler, type ReactNode } from 'react'
import clsx from 'clsx'
import { FormMarksContext } from './FormMarks'
import { Checkbox } from './Checkbox'
import styles from './RadioGroup.module.css'

export interface CheckboxGroupOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

export interface CheckboxGroupProps {
  label: ReactNode
  options: readonly CheckboxGroupOption[]
  value: readonly string[]
  onChange: (value: string[]) => void
  name?: string
  id?: string
  onBlur?: FocusEventHandler<HTMLInputElement>
  orientation?: 'horizontal' | 'vertical'
  /** 'cards': each option is a card to tick, the look of RadioGroup's cards with a box in place of the ring. @default 'default' */
  variant?: 'default' | 'cards'
  help?: ReactNode
  error?: ReactNode
  required?: boolean
  disabled?: boolean
  hideLabel?: boolean
  className?: string
}

/**
 * A controlled set of native checkboxes grouped by a fieldset and legend. The cards variant only changes the
 * presentation: the inputs, the name and the keyboard behaviour stay native.
 */
export function CheckboxGroup({
  label,
  options,
  value,
  onChange,
  name,
  id,
  onBlur,
  orientation = 'vertical',
  variant = 'default',
  help,
  error,
  required = false,
  disabled = false,
  hideLabel = false,
  className,
}: CheckboxGroupProps) {
  const generatedId = useId()
  const groupId = id ?? `checkbox-group-${generatedId}`
  const groupName = name ?? groupId
  const helpId = help !== undefined && help !== null ? `${groupId}-help` : undefined
  const errorId = error !== undefined && error !== null ? `${groupId}-error` : undefined
  // A form marks either its required fields (asterisk) or its optional ones (the word), as FieldShell does.
  const marks = useContext(FormMarksContext)
  const showOptional = marks === 'optional' && !required
  const optionalId = showOptional ? `${groupId}-optional` : undefined
  const describedBy = [optionalId, helpId, errorId].filter(Boolean).join(' ') || undefined
  const selected = new Set(value)
  const hasError = error !== undefined && error !== null

  const changeOption = (optionValue: string, checked: boolean) => {
    const next = new Set(value)
    if (checked) next.add(optionValue)
    else next.delete(optionValue)
    // Keep form state deterministic even when a consumer supplies values in a different order.
    onChange(options.filter((option) => next.has(option.value)).map((option) => option.value))
  }

  return (
    <fieldset
      className={clsx(styles.root, hasError && styles.invalid, disabled && styles.disabled, className)}
      aria-describedby={describedBy}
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

      <span className={clsx(styles.options, orientation === 'vertical' && styles.vertical, variant === 'cards' && styles.cards)}>
        {variant === 'cards' ? options.map((option, index) => {
          const optionId = `${groupId}-option-${index}`
          const optionLabelId = `${optionId}-label`
          const descriptionId = option.description ? `${optionId}-description` : undefined
          const optionDisabled = disabled || option.disabled === true
          return (
            <span className={styles.option} key={option.value}>
              <input
                className={styles.cardInput}
                id={optionId}
                name={groupName}
                type="checkbox"
                value={option.value}
                checked={selected.has(option.value)}
                disabled={optionDisabled}
                aria-invalid={hasError ? true : undefined}
                aria-errormessage={hasError ? errorId : undefined}
                aria-labelledby={optionLabelId}
                aria-describedby={descriptionId}
                onBlur={onBlur}
                onChange={(event) => {
                  if (!optionDisabled) changeOption(option.value, event.target.checked)
                }}
              />
              <label className={clsx(styles.cardLabel, styles.cardCheck)} htmlFor={optionId}>
                <span className={styles.optionLabel} id={optionLabelId}>{option.label}</span>
                {option.description ? (
                  <span className={styles.description} id={descriptionId}>
                    {option.description}
                  </span>
                ) : null}
              </label>
            </span>
          )
        }) : options.map((option, index) => (
          <Checkbox
            key={option.value}
            id={`${groupId}-option-${index}`}
            name={groupName}
            value={option.value}
            checked={selected.has(option.value)}
            disabled={disabled || option.disabled}
            aria-invalid={hasError ? true : undefined}
            aria-errormessage={hasError ? errorId : undefined}
            label={option.label}
            description={option.description}
            onBlur={onBlur}
            onChange={(checked) => changeOption(option.value, checked)}
          />
        ))}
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
