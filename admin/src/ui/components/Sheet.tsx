import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { Overlay } from './Overlay'
import styles from './Sheet.module.css'

export interface SheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Names the sheet and heads it, beside Done. */
  title: string
  children: ReactNode
  footer?: ReactNode
}

/**
 * The phone presentation of the pickers, menus and popovers: a modal bottom sheet with a grabber, the title
 * and Done. It sits on Dialog's modal base, Overlay (portal, focus trap, inert page, scroll lock, focus back
 * to the opener, the opener's theme), with its own frame: a sheet closes with Done, not Dialog's corner X.
 * Escape and a press on the scrim close it too.
 */
export function Sheet({ open, onOpenChange, title, children, footer }: SheetProps) {
  const titleId = `${useId()}-title`
  // What had focus as the sheet opened: its trigger. Done removes the focused element, and a drawer under the
  // sheet would take the focus for its own first control, so Done hands it back to the trigger itself.
  // Read as the sheet opens, before the focus manager moves focus into it (that runs in a later effect).
  const opener = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement
  }, [open])
  const done = () => {
    onOpenChange(false)
    setTimeout(() => {
      const target = opener.current
      if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true })
    })
  }
  return (
    <Overlay
      open={open}
      onOpenChange={onOpenChange}
      labelledBy={titleId}
      overlayClassName={styles.scrim}
      className={styles.sheet}
    >
      <header className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <Button variant="link" className={styles.done} onClick={done}>
          Done
        </Button>
      </header>
      <div className={styles.body}>{children}</div>
      {footer !== undefined && <footer className={styles.foot}>{footer}</footer>}
    </Overlay>
  )
}
