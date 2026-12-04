import { useId, useState, type ReactNode } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import { strokeFor } from './icons'
import styles from './Disclosure.module.css'

export interface DisclosureProps {
  title: string
  /** A short line after the title, shown while closed and open. */
  summary?: string
  defaultOpen?: boolean
  onToggle?: (open: boolean) => void
  children: ReactNode
}

/** A button that shows or hides a region of detail. */
export function Disclosure({ title, summary, defaultOpen = false, onToggle, children }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen)
  const regionId = useId()
  const toggle = () => {
    setOpen(!open)
    onToggle?.(!open)
  }
  return (
    <div className={styles.disclosure}>
      <button type="button" className={styles.button} aria-expanded={open} aria-controls={regionId} onClick={toggle}>
        <IconChevronRight className={styles.chevron} size={14} stroke={strokeFor(14)} aria-hidden />
        <b className={styles.title}>{title}</b>
        {summary && <span className={styles.summary}>{summary}</span>}
      </button>
      <div id={regionId} className={styles.region} hidden={!open}>{children}</div>
    </div>
  )
}
