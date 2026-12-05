import { useCallback, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { FloatingPortal } from '@floating-ui/react'
import { IconCheck, IconSearch } from '@tabler/icons-react'
import clsx from 'clsx'
import { strokeFor } from './icons'
import { Sheet } from './Sheet'
import { Spinner } from './Spinner'
import { usePhonePresentation } from './usePhonePresentation'
import { optionId, type ListboxController, type ListboxOption } from './useListbox'
import styles from './Listbox.module.css'
// The phone sheet's search box is the themed list's search box, the one Select puts over a long list.
import searchStyles from './Select.module.css'

export interface ListboxPopupProps {
  listbox: ListboxController
  open: boolean
  /** The field's label; names the listbox, and titles the sheet on a phone. */
  label: string
  /** The visible (already filtered) options. */
  options: readonly ListboxOption[]
  activeIndex: number | null
  isSelected: (option: ListboxOption) => boolean
  multiple?: boolean
  size: 'sm' | 'md'
  loading: boolean
  loadingText: string
  emptyText: string
  onPick: (option: ListboxOption) => void
  /** Shown above the options and outside the listbox (Select's search box); the options scroll under it. */
  header?: ReactNode
  /**
   * On a phone, present the list as a bottom Sheet, which takes focus. Default: yes, unless the field's
   * reference is an input: a Combobox types there and closes its list when that input loses focus.
   */
  sheet?: boolean
  /** The bottom Sheet at every width, not only on a phone: Select opened by a tap. @default false */
  forceSheet?: boolean
}

/**
 * The list surface shared by Combobox, MultiSelect, Select's themed list and TimeField's time list.
 *
 * Wider than a phone it is a portalled popover whose options are never focused: the field keeps DOM focus
 * and points at the active option with aria-activedescendant, and a press anywhere on the surface is kept
 * from moving focus, so choosing an option never blurs the field.
 *
 * On a phone, and at any width when the field asks with forceSheet (a Select opened by a tap), it is a
 * Sheet titled by the label. The sheet takes focus (its listbox, unless the header's search box took it
 * first) and gives it back to whatever held it as it opened; the whole sheet is the list's floating
 * element, so the field's blur and outside-press checks count Done and the search box as inside.
 * In the sheet the listbox itself is focusable: the arrows move, Enter or Space picks the active option.
 *
 * Options with a `group` are wrapped, run by run, in a `role="group"` labelled by a heading row (the APG
 * "listbox with grouped options" structure). Headings are not in the navigation list, so the arrows and
 * typeahead skip them; option indices and ids stay those of the flat list.
 */
export function ListboxPopup({
  listbox,
  open,
  label,
  options,
  activeIndex,
  isSelected,
  multiple = false,
  size,
  loading,
  loadingText,
  emptyText,
  onPick,
  header,
  sheet,
  forceSheet = false,
}: ListboxPopupProps) {
  const phone = usePhonePresentation()
  if (!open) return null
  const { refs, floatingStyles, getFloatingProps, getItemProps, listRef, listboxId, theme, context } = listbox
  const asSheet = forceSheet || (phone && (sheet ?? !(context.elements.domReference instanceof HTMLInputElement)))
  // Entries past the visible list would count as items for the navigation bounds.
  listRef.current.length = options.length
  const message = options.length > 0 ? null : loading ? loadingText : emptyText
  const tick = <IconCheck size={14} stroke={strokeFor(14)} />

  const renderOption = (option: ListboxOption, index: number) => {
    const selected = isSelected(option)
    return (
      <div
        key={`option:${option.value}`}
        ref={(node) => {
          listRef.current[index] = node
        }}
        role="option"
        id={optionId(listboxId, index)}
        aria-selected={selected}
        aria-disabled={option.disabled || undefined}
        className={clsx(
          styles.option,
          index === activeIndex && styles.active,
          selected && styles.selected,
          option.disabled && styles.optionDisabled,
        )}
        {...getItemProps({
          onClick: () => {
            if (!option.disabled) onPick(option)
          },
        })}
      >
        {multiple ? (
          <span className={clsx(styles.check, styles.box)} aria-hidden="true">
            {selected ? tick : null}
          </span>
        ) : null}
        <span className={styles.optionLabel} title={option.label}>
          {option.label}
        </span>
        {option.description ? <span className={styles.optionDescription}>{option.description}</span> : null}
        {!multiple ? (
          <span className={styles.check} aria-hidden="true">
            {selected ? tick : null}
          </span>
        ) : null}
      </div>
    )
  }

  // Ungrouped options sit directly in the listbox; each run of consecutive options sharing a group is one
  // role="group". An option value may repeat across groups (a recent search that is also a domain).
  const rows: ReactNode[] = []
  for (let index = 0; index < options.length; ) {
    const group = options[index].group
    if (!group) {
      rows.push(renderOption(options[index], index))
      index += 1
      continue
    }
    const start = index
    const members: ReactNode[] = []
    while (index < options.length && options[index].group === group) {
      members.push(renderOption(options[index], index))
      index += 1
    }
    const headingId = `${listboxId}-group-${start}`
    rows.push(
      <div key={`group:${start}`} role="group" aria-labelledby={headingId} className={styles.group}>
        <div role="presentation" id={headingId} className={styles.groupLabel}>
          {group}
        </div>
        {members}
      </div>,
    )
  }

  const content = (
    <>
      {header != null ? <div className={styles.header}>{header}</div> : null}
      <div
        role="listbox"
        id={listboxId}
        aria-label={label}
        aria-multiselectable={multiple || undefined}
        aria-busy={loading || undefined}
        tabIndex={asSheet ? 0 : undefined}
        aria-activedescendant={asSheet && activeIndex !== null ? optionId(listboxId, activeIndex) : undefined}
        className={styles.list}
      >
        {rows}
      </div>
      {message !== null ? (
        <div className={styles.none}>
          {loading ? <Spinner size="sm" decorative /> : null}
          <span>{message}</span>
        </div>
      ) : null}
    </>
  )

  if (asSheet) {
    const pickActive = (event: KeyboardEvent<HTMLDivElement>) => {
      const option = activeIndex !== null ? options[activeIndex] : undefined
      const pick = event.key === 'Enter' || (event.key === ' ' && !context.dataRef.current.typing)
      if (!pick || event.target !== event.currentTarget.querySelector('[role="listbox"]') || !option) return
      event.preventDefault()
      if (!option.disabled) onPick(option)
    }
    return (
      <Sheet
        open
        title={label}
        onOpenChange={(next) => {
          if (!next) context.onOpenChange(false)
        }}
      >
        <SheetList listbox={listbox} activeIndex={activeIndex} onKeyDown={pickActive}>
          {content}
        </SheetList>
      </Sheet>
    )
  }

  return (
    <FloatingPortal>
      <div
        ref={refs.setFloating}
        style={floatingStyles}
        className={clsx(styles.surface, size === 'sm' && styles.surfaceSm, header != null && styles.withHeader)}
        data-theme={theme}
        {...getFloatingProps({ onMouseDown: (event) => event.preventDefault() })}
        // The surface is a plain container: the role, the id and the orientation belong to the listbox. The
        // field that owns DOM focus carries aria-activedescendant (floating-ui puts it here when the
        // reference is not a text input, as Select's field face is not).
        id={undefined}
        role={undefined}
        aria-orientation={undefined}
        aria-activedescendant={undefined}
        tabIndex={undefined}
      >
        {content}
      </div>
    </FloatingPortal>
  )
}

export interface ListboxSearchProps {
  listbox: ListboxController
  /** The field's label; the box is named "Search <label>". */
  label: string
  /** The text in the box: the field's query, or the page's controlled input text. */
  value: string
  activeIndex: number | null
  onSearch: (text: string) => void
  /** Enter: choose (or toggle) the active option. */
  onEnter: () => void
}

/**
 * The search box at the top of a searchable field's phone sheet (Combobox, MultiSelect), where the field
 * itself takes no typing. The arrows reach the list through the sheet's floating-ui handler; Escape closes
 * the sheet. It is not focused as the sheet opens, so no keyboard rises until it is tapped.
 */
export function ListboxSearch({ listbox, label, value, activeIndex, onSearch, onEnter }: ListboxSearchProps) {
  return (
    <span className={searchStyles.search}>
      <IconSearch className={searchStyles.searchIcon} size={15} stroke={strokeFor(15)} aria-hidden="true" />
      <input
        type="text"
        className={searchStyles.searchInput}
        value={value}
        placeholder="Search"
        aria-label={`Search ${label}`}
        aria-autocomplete="list"
        aria-controls={listbox.listboxId}
        aria-activedescendant={activeIndex !== null ? optionId(listbox.listboxId, activeIndex) : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          onEnter()
        }}
      />
    </span>
  )
}

interface SheetListProps {
  listbox: ListboxController
  activeIndex: number | null
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
  children: ReactNode
}

/** The list inside the phone sheet: it hands the sheet to floating-ui as the list's floating element. */
function SheetList({ listbox, activeIndex, onKeyDown, children }: SheetListProps) {
  const { refs, getFloatingProps, listRef } = listbox
  const listEl = useRef<HTMLElement | null>(null)

  // Runs as the sheet mounts, before the sheet's focus trap marks the page inert: focus must already be in
  // the sheet, or the field would see a blur to nowhere and close its list.
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      const surface = node?.closest<HTMLElement>('[role="dialog"]') ?? null
      refs.setFloating(surface)
      listEl.current = node?.querySelector<HTMLElement>('[role="listbox"]') ?? null
      if (surface && !surface.contains(document.activeElement)) listEl.current?.focus({ preventScroll: true })
    },
    [refs],
  )

  // The field only scrolls to moves it made itself; a move made with the arrows in the sheet scrolls here.
  useLayoutEffect(() => {
    if (activeIndex === null || document.activeElement !== listEl.current) return
    listRef.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, listRef])

  return (
    <div
      ref={attach}
      className={styles.sheetList}
      // A press keeps focus where it is, except in a search box at the top, which takes the caret.
      {...getFloatingProps({
        onMouseDown: (event) => {
          if (!(event.target as Element).closest('input')) event.preventDefault()
        },
        onKeyDown,
      })}
      id={undefined}
      role={undefined}
      aria-orientation={undefined}
      aria-activedescendant={undefined}
      tabIndex={undefined}
    >
      {children}
    </div>
  )
}
