import type { KeyboardEvent } from 'react'
import { edgeIndex, stepIndex, typeaheadIndex, useTypeaheadBuffer, type ListboxOption } from './useListbox'

export interface SelectKeysOptions {
  /** The themed list is open. */
  open: boolean
  /** Not disabled and not loading. */
  interactive: boolean
  /** The options the list shows (filtered by its search box), and the active one, an index into them. */
  options: readonly ListboxOption[]
  active: number | null
  moveTo: (index: number | null) => void
  /** Chooses the active option and closes (nothing active: just closes). */
  commitActive: () => void
  closeList: (refocus: boolean) => void
  /** Opens the list with the chosen option active, or with the first enabled one for 'first'. */
  openList: (start?: 'first') => void
}

/**
 * Select's keyboard, from the select itself and from the popover's search box (the key table is in
 * Select.tsx's header). Every key it handles is prevented, and kept from enclosing handlers such as a
 * Dialog's: closed, so the browser opens no popup of its own; open, so the native select never changes
 * underneath the list.
 */
export function useSelectKeys({ open, interactive, options, active, moveTo, commitActive, closeList, openList }: SelectKeysOptions) {
  const typeahead = useTypeaheadBuffer()

  const claim = (event: KeyboardEvent<HTMLElement>) => {
    event.preventDefault()
    // From the search box the key would bubble on to floating-ui's own handler on the list surface.
    event.stopPropagation()
  }

  // The keys of the open list.
  const listKey = (event: KeyboardEvent<HTMLElement>, inSearch: boolean) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        claim(event)
        if (event.altKey) {
          if (event.key === 'ArrowUp') closeList(true)
        } else {
          moveTo(stepIndex(options, active, event.key === 'ArrowDown' ? 1 : -1))
        }
        break
      case 'PageDown':
      case 'PageUp':
        claim(event)
        moveTo(stepIndex(options, active, event.key === 'PageDown' ? 10 : -10))
        break
      case 'Home':
      case 'End':
        claim(event)
        moveTo(edgeIndex(options, event.key === 'Home' ? 'first' : 'last'))
        break
      case 'Enter':
        claim(event)
        commitActive()
        break
      case 'Escape':
        claim(event)
        closeList(true)
        break
      case 'Tab':
        // Not prevented: with focus back on the select, the browser moves it on from there.
        closeList(true)
        break
      case 'ArrowLeft':
      case 'ArrowRight':
        // Some browsers step a closed select's value with these; the search box keeps them for its caret.
        if (!inSearch) claim(event)
        break
      default:
        if (inSearch || event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) break
        claim(event)
        if (event.key === ' ' && !typeahead.typing()) commitActive()
        else moveTo(typeaheadIndex(options, active, typeahead.push(event.key)))
    }
  }

  // A closed select: the keys that would open the browser's popup open the kit list instead (the APG
  // select-only combobox). ArrowUp starts at the first option; the others keep the chosen one active. Letters
  // stay the browser's typeahead, so a Space typed inside a typeahead string stays part of it.
  const closedKey = (event: KeyboardEvent<HTMLElement>) => {
    const { key, altKey, ctrlKey, metaKey } = event
    if (ctrlKey || metaKey) return
    if (key.length === 1 && key !== ' ') {
      if (!altKey) typeahead.push(key)
      return
    }
    const arrow = key === 'ArrowDown' || key === 'ArrowUp'
    const opens = arrow || (!altKey && (key === 'Enter' || key === 'F4' || (key === ' ' && !typeahead.typing())))
    if (!opens) return
    claim(event)
    openList(key === 'ArrowUp' && !altKey ? 'first' : undefined)
  }

  return {
    /** On the select: the open list's keys, or, closed, the keys that open it. */
    onSelectKey(event: KeyboardEvent<HTMLSelectElement>) {
      if (open) listKey(event, false)
      else if (interactive) closedKey(event)
    },
    /** In the popover's search box. */
    onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
      listKey(event, true)
    },
  }
}
