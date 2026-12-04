import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { IconMinus, IconPlus } from '@tabler/icons-react'
import clsx from 'clsx'
import { FieldShell, type FieldStatus } from './FieldShell'
import { parseAmount } from './parseAmount'
import styles from './NumberField.module.css'

export type NumberGrouping = 'en-IN' | 'en-US' | false
export type NumberFieldSize = 'sm' | 'md'

export interface NumberFieldProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    | 'children'
    | 'defaultValue'
    | 'inputMode'
    | 'max'
    | 'min'
    | 'onChange'
    | 'prefix'
    | 'size'
    | 'step'
    | 'type'
    | 'value'
  > {
  label: string
  value: number | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  step?: number
  precision?: number
  /** Grouping is display-only; focus always reveals raw decimal digits. @default false */
  grouping?: NumberGrouping
  prefix?: ReactNode
  suffix?: ReactNode
  /** Adds compact increment/decrement buttons. Arrow keys work whether or not these are shown. */
  stepper?: boolean
  /**
   * Accepts how people write money: 5000, 5,000, 1,20,000, 10k, 1.5m, 1.5L, 2cr, with a currency sign. Typing
   * is not filtered; text that reads is reported as it is typed, and on blur it is shown in `grouping` (or the
   * error, if it does not read). Without it nothing changes.
   * @default false
   */
  amount?: boolean
  /** Says "Optional" after the label. */
  optional?: boolean
  size?: NumberFieldSize
  help?: ReactNode
  error?: ReactNode
  hideLabel?: boolean
  status?: FieldStatus
  /** Class on the complete field. Use inputClassName for the native control. */
  className?: string
  inputClassName?: string
}

const EDITABLE_NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d*)?$/
const TRANSIENT_NUMBER = new Set(['-', '.', '-.'])

function safePrecision(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return undefined
  return Math.min(20, Math.max(0, Math.trunc(value)))
}

function round(value: number, precision: number | undefined) {
  // Without an explicit precision the field must preserve every number the
  // caller can represent.  Rounding to an arbitrary significant-digit count
  // corrupts otherwise safe large integers merely by focusing and blurring.
  if (precision === undefined) return value
  return Number(value.toFixed(precision))
}

function normalise(value: number, min: number | undefined, max: number | undefined, precision: number | undefined) {
  let next = value
  if (min !== undefined) next = Math.max(min, next)
  if (max !== undefined) next = Math.min(max, next)
  next = round(next, precision)
  if (min !== undefined) next = Math.max(min, next)
  if (max !== undefined) next = Math.min(max, next)
  return Object.is(next, -0) ? 0 : next
}

function parseRaw(raw: string): number | null | undefined {
  if (raw === '') return null
  if (!EDITABLE_NUMBER.test(raw) || TRANSIENT_NUMBER.has(raw)) return undefined
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

function rawNumber(value: number | null, precision: number | undefined) {
  if (value === null || !Number.isFinite(value)) return ''
  return precision === undefined ? String(value) : value.toFixed(precision)
}

function displayNumber(value: number | null, grouping: NumberGrouping, precision: number | undefined) {
  if (value === null || !Number.isFinite(value)) return ''
  if (grouping === false) return rawNumber(value, precision)
  return new Intl.NumberFormat(grouping, {
    useGrouping: true,
    minimumFractionDigits: precision,
    maximumFractionDigits: precision ?? 20,
  }).format(value)
}

function amountMessage(grouping: NumberGrouping) {
  return `Use digits, like 5000, 10k or 1.5${grouping === 'en-IN' ? 'L' : 'm'}.`
}

function valuesMatch(left: number | null | undefined, right: number | null) {
  return left !== undefined && Object.is(left, right)
}

export const NumberField = forwardRef<HTMLInputElement, NumberFieldProps>(function NumberField(
  {
    label,
    value,
    onChange,
    min,
    max,
    step = 1,
    precision,
    grouping = false,
    prefix,
    suffix,
    stepper = false,
    amount = false,
    optional,
    size = 'md',
    help,
    error,
    hideLabel = false,
    status = 'default',
    className,
    inputClassName,
    id,
    required,
    disabled,
    readOnly,
    onFocus,
    onBlur,
    onKeyDown,
    'aria-describedby': describedBy,
    'aria-invalid': ariaInvalid,
    'aria-required': ariaRequired,
    ...rest
  },
  forwardedRef,
) {
  const generatedId = useId()
  const controlId = id ?? `number-${generatedId}`
  const inputRef = useRef<HTMLInputElement>(null)
  const normalisedPrecision = safePrecision(precision)
  const [focused, setFocused] = useState(false)
  const [raw, setRaw] = useState(() => displayNumber(value, grouping, normalisedPrecision))
  const [announcement, setAnnouncement] = useState('')
  // An amount that could not be read: the text stays as typed until it is fixed.
  const [unreadable, setUnreadable] = useState(false)
  // Keyboard focus (Tab) selects the whole value, so typing replaces it. Focus swaps grouped text for raw
  // digits, and rewriting the input collapses that selection to a caret at the end: typed digits were
  // appended (50,000 then 60000 became 5,000,060,000). The swap restores a selection the browser made.
  const reselectAllRef = useRef(false)
  useImperativeHandle(forwardedRef, () => inputRef.current as HTMLInputElement, [])

  useLayoutEffect(() => {
    if (!reselectAllRef.current) return
    reselectAllRef.current = false
    const input = inputRef.current
    if (input && input.ownerDocument.activeElement === input) input.select()
  }, [raw])

  // What the text means: a plain number, or in amount mode any way of writing money (10k, 1.5L).
  const readText = amount ? parseAmount : parseRaw

  useEffect(() => {
    setRaw((currentRaw) => {
      if (unreadable && value === null) return currentRaw
      const parsed = readText(currentRaw)
      if (focused && valuesMatch(parsed, value)) return currentRaw
      return focused ? rawNumber(value, normalisedPrecision) : displayNumber(value, grouping, normalisedPrecision)
    })
  }, [focused, grouping, normalisedPrecision, readText, unreadable, value])

  // A value set from outside (a reset, a loaded record) replaces the unreadable text and its error.
  useEffect(() => {
    if (value !== null) setUnreadable(false)
  }, [value])

  const shownError = unreadable ? amountMessage(grouping) : error
  const hasError = shownError !== undefined && shownError !== null
  const effectiveStatus = hasError ? 'error' : status
  const formattedMin = min === undefined ? undefined : displayNumber(min, grouping, normalisedPrecision)
  const formattedMax = max === undefined ? undefined : displayNumber(max, grouping, normalisedPrecision)
  const rangeHelp =
    min !== undefined && max !== undefined
      ? `Allowed range: ${formattedMin} to ${formattedMax}.`
      : min !== undefined
        ? `Minimum: ${formattedMin}.`
        : max !== undefined
          ? `Maximum: ${formattedMax}.`
          : undefined
  const effectiveHelp =
    help !== undefined && help !== null && rangeHelp ? (
      <>
        {help} {rangeHelp}
      </>
    ) : (help ?? rangeHelp)

  const emitSteppedValue = (direction: 1 | -1, multiplier = 1) => {
    const parsed = readText(raw)
    const base = typeof parsed === 'number' ? parsed : value ?? 0
    const usableStep = Number.isFinite(step) && step > 0 ? step : 1
    const unbounded = base + direction * usableStep * multiplier
    const next = normalise(unbounded, min, max, normalisedPrecision)
    setRaw(rawNumber(next, normalisedPrecision))
    setAnnouncement(next !== unbounded ? `Value adjusted to ${displayNumber(next, grouping, normalisedPrecision)}.` : '')
    if (!Object.is(next, value)) onChange(next)
  }

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    setFocused(false)
    if (amount) {
      const read = parseAmount(raw)
      if (read === undefined) {
        setUnreadable(true)
        onChange(null)
      } else if (read === null) {
        setRaw('')
        if (value !== null) onChange(null)
      } else {
        const next = normalise(read, min, max, normalisedPrecision)
        setRaw(displayNumber(next, grouping, normalisedPrecision))
        setAnnouncement(next !== read ? `Value adjusted to ${displayNumber(next, grouping, normalisedPrecision)}.` : '')
        if (!Object.is(next, value)) onChange(next)
      }
      onBlur?.(event)
      return
    }
    const parsed = parseRaw(raw)
    if (parsed === undefined) {
      setRaw(displayNumber(value, grouping, normalisedPrecision))
    } else if (parsed === null) {
      setRaw('')
      if (value !== null) onChange(null)
    } else {
      const next = normalise(parsed, min, max, normalisedPrecision)
      setRaw(displayNumber(next, grouping, normalisedPrecision))
      setAnnouncement(next !== parsed ? `Value adjusted to ${displayNumber(next, grouping, normalisedPrecision)}.` : '')
      if (!Object.is(next, value)) onChange(next)
    }
    onBlur?.(event)
  }

  const atMaximum = max !== undefined && value !== null && value >= max
  const atMinimum = min !== undefined && value !== null && value <= min

  return (
    <FieldShell
      id={controlId}
      label={label}
      required={required}
      optional={optional}
      hideLabel={hideLabel}
      help={effectiveHelp}
      error={shownError}
      status={effectiveStatus}
      describedBy={describedBy}
      className={className}
    >
      {(accessibility) => (
        <>
          <span
            className={clsx(
              styles.field,
              styles[size],
              effectiveStatus !== 'default' && styles[effectiveStatus],
              disabled && styles.disabled,
            )}
          >
            {prefix !== undefined && prefix !== null ? <span className={styles.prefix}>{prefix}</span> : null}
            <input
              {...rest}
              {...accessibility}
              ref={inputRef}
              type="text"
              inputMode={amount ? 'text' : 'decimal'}
              value={raw}
              required={required}
              disabled={disabled}
              readOnly={readOnly}
              aria-invalid={accessibility['aria-invalid'] ?? ariaInvalid}
              aria-required={accessibility['aria-required'] ?? ariaRequired}
              className={clsx(styles.input, inputClassName)}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const nextRaw = event.target.value
                if (amount) setUnreadable(false)
                else if (!EDITABLE_NUMBER.test(nextRaw)) return
                setRaw(nextRaw)
                // Text that reads is reported at once, so Enter submits what was typed; the error waits for blur.
                const parsed = readText(nextRaw)
                if (parsed === null) {
                  if (value !== null) onChange(null)
                } else if (parsed !== undefined && !Object.is(parsed, value)) {
                  onChange(parsed)
                }
              }}
              onFocus={(event) => {
                const input = event.currentTarget
                const nextRaw = unreadable ? raw : rawNumber(value, normalisedPrecision)
                // Only a whole-value selection is restored: a click keeps its caret where it landed.
                reselectAllRef.current =
                  nextRaw !== input.value &&
                  input.value !== '' &&
                  input.selectionStart === 0 &&
                  input.selectionEnd === input.value.length
                setFocused(true)
                setRaw(nextRaw)
                onFocus?.(event)
              }}
              onBlur={handleBlur}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                onKeyDown?.(event)
                if (event.defaultPrevented || disabled || readOnly) return
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                emitSteppedValue(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey ? 10 : 1)
              }}
            />
            {suffix !== undefined && suffix !== null ? <span className={styles.suffix}>{suffix}</span> : null}
            {stepper ? (
              <span className={styles.stepper}>
                <button
                  type="button"
                  className={styles.stepButton}
                  aria-label={`Decrease ${label}`}
                  disabled={disabled || readOnly || atMinimum}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => emitSteppedValue(-1)}
                >
                  <IconMinus size={16} stroke={2} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.stepButton}
                  aria-label={`Increase ${label}`}
                  disabled={disabled || readOnly || atMaximum}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => emitSteppedValue(1)}
                >
                  <IconPlus size={16} stroke={2} aria-hidden="true" />
                </button>
              </span>
            ) : null}
          </span>
          <span className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
            {announcement}
          </span>
        </>
      )}
    </FieldShell>
  )
})
