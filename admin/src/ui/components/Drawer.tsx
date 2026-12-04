import { useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Dialog, type DialogProps } from './Dialog'
import { usePhonePresentation } from './usePhonePresentation'
import styles from './Drawer.module.css'

export type DrawerSize = 'sm' | 'md' | 'lg'

export interface DrawerProps extends Omit<DialogProps, 'size' | 'description' | 'square'> {
  size?: DrawerSize
  sub?: ReactNode
}

/** Detail surface composed on the modal Dialog base, a modal at every width. Tablet and desktop: a floating panel
 *  from the right edge. Phone: a bottom sheet at medium height (66%) that its grabber switches to tall (92%) and back. */
export function Drawer({ size = 'md', sub, className, overlayClassName, children, open, ...props }: DrawerProps) {
  const phone = usePhonePresentation()
  const [tall, setTall] = useState(false)

  useEffect(() => {
    if (!open) setTall(false)
  }, [open])

  return (
    <Dialog
      {...props}
      open={open}
      size="xl"
      description={sub}
      square
      className={clsx(styles.drawer, styles[size], phone && tall && styles.tall, className)}
      overlayClassName={clsx(styles.drawerOverlay, overlayClassName)}
    >
      {phone ? (
        <button
          type="button"
          className={styles.grabber}
          aria-label="Make the panel taller or shorter"
          aria-pressed={tall}
          onClick={() => setTall((value) => !value)}
        />
      ) : null}
      {children}
    </Dialog>
  )
}
