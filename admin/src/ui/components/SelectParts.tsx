import {
  useCallback,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { IconSearch } from '@tabler/icons-react'
import { strokeFor } from './icons'
import { optionId, type ListboxOption } from './useListbox'
import type { TouchTapHandlers } from './useTouchTap'
import styles from './Select.module.css'

/* Pieces of Select (Select.tsx), kept apart so that file stays under the kit's size limit. */

export interface SelectLabelProps {
  htmlFor: string
  label: string
  /** Visually hidden, still the select's name. */
  hidden: boolean
  /** The form marks required fields: an asterisk after the label. */
  asterisk: boolean
  /** The form marks optional fields and this one is: "Optional" after the label, with this id. */
  optionalId?: string
  /** A tap on the label opens the list in a sheet, as a tap on the field does (useTouchTap). */
  tap: TouchTapHandlers
}

/** The select's <label>, always rendered: it names the select even when hidden. */
export function SelectLabel({ htmlFor, label, hidden, asterisk, optionalId, tap }: SelectLabelProps) {
  return (
    <label htmlFor={htmlFor} className={hidden ? styles.visuallyHidden : styles.label} {...tap}>
      {label}
      {asterisk ? (
        <span className={styles.required} aria-hidden="true">
          *
        </span>
      ) : null}
      {optionalId !== undefined ? (
        <span className={styles.optional} id={optionalId} aria-hidden="true">
          Optional
        </span>
      ) : null}
    </label>
  )
}

/** The native options, each run of consecutive options sharing a group inside one <optgroup>. */
export function NativeOptions({ options }: { options: readonly ListboxOption[] }) {
  const rows: ReactNode[] = []
  const option = (item: ListboxOption) => (
    <option key={item.value} value={item.value} disabled={item.disabled}>
      {item.label}
    </option>
  )
  for (let index = 0; index < options.length; ) {
    const group = options[index].group
    if (!group) {
      rows.push(option(options[index]))
      index += 1
      continue
    }
    const start = index
    const members: ReactNode[] = []
    while (index < options.length && options[index].group === group) {
      members.push(option(options[index]))
      index += 1
    }
    rows.push(
      <optgroup key={`group:${start}`} label={group}>
        {members}
      </optgroup>,
    )
  }
  return <>{rows}</>
}

export interface SelectSearchProps {
  /** The select's label; the box is named "Search <label>". */
  label: string
  listboxId: string
  value: string
  activeIndex: number | null
  onSearch: (text: string) => void
  /** The open list's keys, as on the select. */
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  onBlur: (event: FocusEvent<HTMLInputElement>) => void
  /** Select reads it to tell a move between the select and the box from focus leaving the field. */
  inputRef: MutableRefObject<HTMLInputElement | null>
}

/**
 * The search box over more than six options in the popover (mockup .pop-s). It takes focus as it mounts,
 * so typing goes straight into it. (In a sheet Select uses ListboxSearch instead, which waits for a tap, so
 * no keyboard rises over the list.)
 */
export function SelectSearch({ label, listboxId, value, activeIndex, onSearch, onKeyDown, onBlur, inputRef }: SelectSearchProps) {
  // FloatingPortal renders the box a commit after the list opens, so an effect in Select would run before it
  // exists; the stable callback runs once per mount.
  const attach = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node
      node?.focus({ preventScroll: true })
    },
    [inputRef],
  )

  // The list surface keeps every press from moving focus; inside the search box a press may place the caret.
  const handlePress = (event: MouseEvent<HTMLSpanElement>) => {
    event.stopPropagation()
    if (event.target === inputRef.current) return
    event.preventDefault()
    inputRef.current?.focus({ preventScroll: true })
  }

  return (
    <span className={styles.search} onMouseDown={handlePress}>
      <IconSearch className={styles.searchIcon} size={15} stroke={strokeFor(15)} aria-hidden="true" />
      <input
        ref={attach}
        type="text"
        className={styles.searchInput}
        value={value}
        placeholder="Search"
        aria-label={`Search ${label}`}
        aria-autocomplete="list"
        aria-controls={listboxId}
        aria-activedescendant={activeIndex !== null ? optionId(listboxId, activeIndex) : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
    </span>
  )
}
