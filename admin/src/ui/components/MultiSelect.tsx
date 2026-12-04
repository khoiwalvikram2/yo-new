import {
  forwardRef,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { useMergeRefs } from '@floating-ui/react'
import { IconChevronDown, IconX } from '@tabler/icons-react'
import clsx from 'clsx'
import { FieldShell, type FieldStatus } from './FieldShell'
import { ListboxPopup, ListboxSearch } from './ListboxPopup'
import { Spinner } from './Spinner'
import { strokeFor } from './icons'
import { usePhonePresentation } from './usePhonePresentation'
import {
  edgeIndex,
  filterOptions,
  firstEnabledIndex,
  optionId,
  useControllableState,
  useListbox,
  type ListboxFilter,
  type ListboxOption,
} from './useListbox'
import styles from './Listbox.module.css'

const EMPTY: readonly string[] = []

/* A many-value picker: Combobox's input and list (aria-multiselectable) with the chosen values as
 * tokens in the field, each token one button that removes its value; past maxTagCount they fold into
 * "+N more". It replaces antd `Select mode="multiple"` (14 files). Choosing an option toggles it and keeps
 * the list open, and the typed search is cleared (antd's autoClearSearchValue).
 *
 * Keyboard, in addition to Combobox's (see Combobox.tsx):
 *   Enter            toggle the active option; the list stays open
 *   Backspace        with an empty input, remove the last chosen value
 *   Tab              close without toggling (unlike Combobox, and unlike antd: leaving the field must
 *                    never silently remove a chosen value)
 *   Tab / Shift+Tab  each token ("Remove <label>") is a tab stop before the input
 * The chosen values are also read out as the input's description ("2 selected: A, B"), and each add or
 * removal is announced.
 *
 * On a phone the list is a bottom sheet (ListboxPopup) and the field takes no typing, so no keyboard rises
 * over the sheet: a searchable field's search box sits at the top of the sheet instead, with the same
 * filter, onInputChange and controlled inputValue, and Enter there toggles the active option. */

export interface MultiSelectProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'children' | 'defaultValue' | 'onChange' | 'prefix' | 'role' | 'size' | 'type' | 'value'
  > {
  /** Always rendered as a <label>; `hideLabel` keeps it for assistive tech only. It also names the list. */
  label: string
  optional?: boolean
  hideLabel?: boolean
  options: readonly ListboxOption[]
  /** Controlled values, in the order they were chosen. Omit it (and use defaultValue) for uncontrolled. */
  value?: readonly string[]
  defaultValue?: readonly string[]
  /** The new values and their options (a value no longer in `options` gets its last known option). */
  onChange?: (values: string[], options: ListboxOption[]) => void
  /** false: no typing; typeahead jumps by first letters. @default true */
  searchable?: boolean
  /** Typing makes the first match active, so Enter toggles it (antd `defaultActiveFirstOption`). @default true */
  autoHighlight?: boolean
  /** Replaces the default case-insensitive label match; `false` keeps every option (the server filters). */
  filter?: ListboxFilter | false
  /** Controlled input text. When set, the field never rewrites the text itself. */
  inputValue?: string
  /** Every edit of the text, '' when a search ends (antd `onSearch`, for server search). */
  onInputChange?: (text: string) => void
  /** @default false */
  loading?: boolean
  /** @default 'Loading…' */
  loadingText?: string
  /** @default 'No matches' */
  emptyText?: string
  /** A button that removes every value (antd `allowClear`). @default false */
  clearable?: boolean
  /** Tokens shown before a "+N more" summary (antd `maxTagCount` as a number); Infinity shows all. @default 3 */
  maxTagCount?: number
  /** Both var(--ctl) tall; sm (filter bars) sets smaller text. @default 'md' */
  size?: 'sm' | 'md'
  help?: ReactNode
  error?: ReactNode
  status?: FieldStatus
  /** Class on the complete field. Use inputClassName for the native control. */
  className?: string
  inputClassName?: string
}

export const MultiSelect = forwardRef<HTMLInputElement, MultiSelectProps>(function MultiSelect(
  {
    label,
    hideLabel = false,
    options,
    value,
    defaultValue = EMPTY,
    onChange,
    searchable = true,
    autoHighlight = true,
    filter,
    inputValue,
    onInputChange,
    loading = false,
    loadingText = 'Loading…',
    emptyText = 'No matches',
    clearable = false,
    maxTagCount = 3,
    size = 'md',
    help,
    error,
    status = 'default',
    className,
    inputClassName,
    id,
    name,
    placeholder,
    required,
    optional,
    disabled,
    readOnly,
    onKeyDown,
    onClick,
    onBlur,
    'aria-describedby': describedBy,
    'aria-invalid': ariaInvalid,
    'aria-required': ariaRequired,
    ...rest
  },
  forwardedRef,
) {
  const generatedId = useId()
  const controlId = id ?? `multiselect-${generatedId}`
  const selectionId = `${controlId}-selection`
  const [values, setValues] = useControllableState<readonly string[]>(value, defaultValue)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const [query, setQuery] = useState<string | null>(null)
  // Options chosen here, so chips keep their labels when a server search drops them from `options`.
  const [known, setKnown] = useState<ReadonlyMap<string, ListboxOption>>(() => new Map())
  const [announcement, setAnnouncement] = useState('')
  const faceRef = useRef<HTMLSpanElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const phone = usePhonePresentation()
  // Whether the field's own input takes typing; on a phone a searchable field searches in its sheet.
  const typing = searchable && !phone

  const interactive = !disabled && !readOnly
  const searchText = inputValue !== undefined ? inputValue : query
  const visible = useMemo(
    () => filterOptions(options, searchable ? searchText : null, filter),
    [options, searchable, searchText, filter],
  )
  const active = activeIndex !== null && activeIndex < visible.length ? activeIndex : null
  const chosen = useMemo(() => new Set(values), [values])
  const optionFor = (optionValue: string): ListboxOption =>
    options.find((option) => option.value === optionValue) ??
    known.get(optionValue) ?? { value: optionValue, label: optionValue }
  const chosenOptions = values.map(optionFor)
  const text = inputValue !== undefined ? inputValue : (query ?? '')

  const dropQuery = () => {
    if (query === null) return
    setQuery(null)
    if (inputValue === undefined && query !== '') onInputChange?.('')
  }

  const commit = (next: string[], message: string) => {
    setValues(next)
    onChange?.(next, next.map(optionFor))
    setAnnouncement(message)
  }

  const remove = (optionValue: string) => {
    const option = optionFor(optionValue)
    commit(
      values.filter((v) => v !== optionValue),
      `Removed ${option.label}`,
    )
  }

  const toggle = (option: ListboxOption) => {
    if (option.disabled) return
    if (chosen.has(option.value)) {
      remove(option.value)
    } else {
      setKnown((previous) => new Map(previous).set(option.value, option))
      commit([...values, option.value], `Added ${option.label}`)
    }
    if (query !== null) {
      // The search is cleared after a choice, so the active option moves to its place in the full list.
      dropQuery()
      const index = filterOptions(options, inputValue ?? null, filter).findIndex((o) => o.value === option.value)
      setActiveIndex(index === -1 ? null : index)
    }
  }

  const openList = (index?: number | null) => {
    if (!interactive) return
    setOpen(true)
    setActiveIndex(index !== undefined ? index : null)
    setAnnouncement('')
  }

  const closeList = () => {
    setOpen(false)
    setActiveIndex(null)
    dropQuery()
  }

  const clearAll = () => {
    if (values.length > 0) commit([], 'All selections removed')
    if (inputValue !== undefined && inputValue !== '') onInputChange?.('')
    closeList()
    inputRef.current?.focus({ preventScroll: true })
  }

  const listbox = useListbox({
    open,
    onOpenChange: (next, edge) => (next ? openList(edgeIndex(visible, edge)) : closeList()),
    activeIndex: active,
    onNavigate: setActiveIndex,
    options: visible,
    typeahead: !searchable && interactive,
    onTypeaheadMatch: (index) => (open ? setActiveIndex(index) : openList(index)),
    faceRef,
  })
  const inputRefs = useMergeRefs([listbox.refs.setReference, inputRef, forwardedRef])
  const faceRefs = useMergeRefs<HTMLSpanElement>([faceRef, listbox.refs.setPositionReference])

  const toggleActive = () => {
    const option = active !== null ? visible[active] : undefined
    if (option) toggle(option)
    else closeList()
  }

  // floating-ui's own handlers run first and prevent the keys they use; only the caller's
  // preventDefault opts out of the field's keys (as in Combobox).
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const claimed = event.defaultPrevented
    onKeyDown?.(event)
    if ((!claimed && event.defaultPrevented) || !interactive) return
    switch (event.key) {
      case 'Enter':
        if (open) {
          event.preventDefault()
          toggleActive()
        } else if (!typing) {
          event.preventDefault()
          openList(edgeIndex(visible, 'first'))
        }
        break
      case ' ':
        if (!typing && !claimed && !listbox.context.dataRef.current.typing) {
          event.preventDefault()
          if (open) toggleActive()
          else openList(edgeIndex(visible, 'first'))
        }
        break
      case 'Backspace':
        if (text === '' && values.length > 0) remove(values[values.length - 1])
        break
      case 'Escape':
        if (open) {
          event.preventDefault()
          event.stopPropagation()
          closeList()
        }
        break
      case 'ArrowUp':
        if (open && event.altKey) {
          event.preventDefault()
          closeList()
        }
        break
      case 'Home':
      case 'End':
        if (open && !searchable) {
          event.preventDefault()
          const index = edgeIndex(visible, event.key === 'Home' ? 'first' : 'last')
          if (index !== null) setActiveIndex(index)
        }
        break
      case 'Tab':
        // Closes without toggling (see the header): focus moves on with the values as they are.
        if (open) closeList()
        break
    }
  }

  const search = (typed: string) => {
    setQuery(typed)
    onInputChange?.(typed)
    setAnnouncement('')
    setOpen(true)
    setActiveIndex(autoHighlight && typed.trim() !== '' ? firstEnabledIndex(filterOptions(options, typed, filter)) : null)
  }

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (typing && interactive) search(event.target.value)
  }

  const handleClick = (event: MouseEvent<HTMLInputElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || !interactive) return
    if (!open) openList()
    else if (!typing) closeList()
  }

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    onBlur?.(event)
    // Focus moving into the list's phone sheet is not leaving the field (the popover never takes focus).
    const next = event.relatedTarget
    if (next instanceof Node && listbox.refs.floating.current?.contains(next)) return
    if (open || query !== null) closeList()
  }

  const handleFaceMouseDown = (event: MouseEvent<HTMLSpanElement>) => {
    if (!interactive || event.button !== 0) return
    const target = event.target as HTMLElement
    if (target === inputRef.current || target.closest('button')) return
    event.preventDefault()
    inputRef.current?.focus({ preventScroll: true })
    if (open) closeList()
    else openList()
  }

  const hasError = error !== undefined && error !== null
  const effectiveStatus: FieldStatus = hasError ? 'error' : status
  const canClear = clearable && interactive && (values.length > 0 || (inputValue !== undefined && inputValue !== ''))
  const shownCount = Math.max(0, Math.floor(maxTagCount))
  const shownChips = chosenOptions.slice(0, shownCount)
  const hiddenChips = chosenOptions.slice(shownCount)
  const resultsText = !open
    ? ''
    : loading
      ? loadingText
      : visible.length === 0
        ? emptyText
        : searchText !== null && searchText.trim() !== ''
          ? `${visible.length} ${visible.length === 1 ? 'option' : 'options'} available`
          : ''
  const liveText = [announcement, resultsText].filter(Boolean).join('. ')

  const referenceProps = listbox.getReferenceProps({
    ...rest,
    onKeyDown: handleKeyDown,
    onClick: handleClick,
    onBlur: handleBlur,
    onChange: handleInput,
  })

  return (
    <FieldShell
      id={controlId}
      label={label}
      required={required}
      optional={optional}
      hideLabel={hideLabel}
      help={help}
      error={error}
      status={effectiveStatus}
      describedBy={[describedBy, values.length > 0 ? selectionId : undefined].filter(Boolean).join(' ') || undefined}
      className={className}
    >
      {(accessibility) => (
        <>
          <span
            ref={faceRefs}
            className={clsx(
              styles.field,
              styles.multi,
              size === 'sm' && styles.sm,
              effectiveStatus !== 'default' && styles[effectiveStatus],
              disabled && styles.disabled,
            )}
            onMouseDown={handleFaceMouseDown}
          >
            <span className={styles.values}>
              {shownChips.map((option) => {
                const text = (
                  <span className={styles.chipLabel} title={option.label}>
                    {option.label}
                  </span>
                )
                return interactive ? (
                  <button
                    key={option.value}
                    type="button"
                    className={styles.chip}
                    aria-label={`Remove ${option.label}`}
                    onClick={() => {
                      remove(option.value)
                      inputRef.current?.focus({ preventScroll: true })
                    }}
                  >
                    {text}
                    <IconX size={12} stroke={strokeFor(12)} aria-hidden="true" />
                  </button>
                ) : (
                  <span key={option.value} className={styles.chip}>
                    {text}
                  </span>
                )
              })}
              {hiddenChips.length > 0 ? (
                <span className={clsx(styles.chip, styles.more)} title={hiddenChips.map((o) => o.label).join(', ')}>
                  +{hiddenChips.length} more
                  <span className={styles.visuallyHidden}> selected</span>
                </span>
              ) : null}
              <input
                {...referenceProps}
                {...accessibility}
                ref={inputRefs}
                type="text"
                role="combobox"
                value={text}
                placeholder={values.length === 0 ? placeholder : undefined}
                disabled={disabled}
                readOnly={readOnly || !typing}
                required={required && values.length === 0}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-autocomplete={typing ? 'list' : 'none'}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listbox.listboxId : undefined}
                aria-activedescendant={open && active !== null ? optionId(listbox.listboxId, active) : undefined}
                aria-busy={loading || undefined}
                aria-invalid={accessibility['aria-invalid'] ?? ariaInvalid}
                aria-required={accessibility['aria-required'] ?? ariaRequired}
                className={clsx(styles.input, styles.multiInput, !typing && styles.selectOnly, inputClassName)}
              />
            </span>
            {canClear ? (
              <button
                type="button"
                className={styles.clearButton}
                aria-label={`Clear ${label}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={clearAll}
              >
                <IconX size={14} stroke={strokeFor(14)} aria-hidden="true" />
              </button>
            ) : null}
            <span className={styles.affix} aria-hidden="true">
              {loading ? <Spinner size="sm" decorative /> : <IconChevronDown size={14} stroke={strokeFor(14)} />}
            </span>
          </span>
          {values.length > 0 ? (
            <span id={selectionId} className={styles.visuallyHidden}>
              {`${values.length} selected: ${chosenOptions.map((option) => option.label).join(', ')}`}
            </span>
          ) : null}
          <span className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
            {liveText}
          </span>
          {name ? values.map((v) => <input key={v} type="hidden" name={name} value={v} />) : null}
          <ListboxPopup
            listbox={listbox}
            open={open}
            label={label}
            options={visible}
            activeIndex={active}
            isSelected={(option) => chosen.has(option.value)}
            multiple
            size={size}
            loading={loading}
            loadingText={loadingText}
            emptyText={emptyText}
            onPick={toggle}
            header={
              phone && searchable ? (
                <ListboxSearch
                  listbox={listbox}
                  label={label}
                  value={text}
                  activeIndex={active}
                  onSearch={search}
                  onEnter={toggleActive}
                />
              ) : undefined
            }
            sheet
          />
        </>
      )}
    </FieldShell>
  )
})
