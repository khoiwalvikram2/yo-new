import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { TR } from './Table'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

interface ActivatableRowProps {
  activate?: () => void
  open: boolean
  /** Its select checkbox is checked: `data-selected` lets the skin tint the row without reading the box. */
  selected?: boolean
  children: ReactNode
}

/**
 * A row remains clickable from a plain cell, but becomes a keyboard stop only when none of its
 * cells already contains a focusable control. That prevents a row and every control inside it
 * from becoming duplicate stops in the same table record.
 */
export function ActivatableRow({ activate, open, selected = false, children }: ActivatableRowProps) {
  const ref = useRef<HTMLTableRowElement>(null)
  const [hasFocusableCell, setHasFocusableCell] = useState(true)

  useLayoutEffect(() => {
    const next = Boolean(ref.current?.querySelector(FOCUSABLE))
    setHasFocusableCell((current) => (current === next ? current : next))
  }, [children])

  const keyboardActive = Boolean(activate) && !hasFocusableCell

  const activateFromClick = (event: MouseEvent<HTMLTableRowElement>) => {
    if (!activate) return
    const target = event.target
    if (target instanceof Element && target.closest(FOCUSABLE)) return
    activate()
  }

  const activateFromKeyboard = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (!keyboardActive || event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    activate?.()
  }

  return (
    <TR
      ref={ref}
      interactive={Boolean(activate)}
      open={open}
      data-selected={selected ? 'true' : undefined}
      tabIndex={keyboardActive ? 0 : undefined}
      onClick={activateFromClick}
      onKeyDown={activateFromKeyboard}
    >
      {children}
    </TR>
  )
}
