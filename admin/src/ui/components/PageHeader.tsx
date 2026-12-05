import { useLayoutEffect, useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowLeft, IconDots } from '@tabler/icons-react'
import clsx from 'clsx'
import { IconButton } from './IconButton'
import { Menu } from './Menu'
import { usePageHeaderSlot } from './pageHeaderSlot'
import { strokeFor } from './icons'
import styles from './PageHeader.module.css'

export interface PageHeaderBackLink {
  to: string
  /** Accessible name and tooltip for the back icon. */
  label: string
}

interface PageHeaderBackAction {
  label: string
  onClick: () => void
  disabled?: boolean
}

export interface PageHeaderProps extends Omit<HTMLAttributes<HTMLElement>, 'title' | 'children'> {
  /** The routed page's only level-one heading. */
  title: ReactNode
  /** @deprecated Category copy is no longer rendered in page headings. */
  eyebrow?: ReactNode
  /** @deprecated Descriptive copy is no longer rendered in page headings. */
  sub?: ReactNode
  /** Operational identity/status, displayed beside actions rather than beneath the title. */
  meta?: ReactNode
  actions?: ReactNode
  /** Secondary actions as MenuItems (Refresh, Export...): in the toolbar's "…" menu when the shell has one, else in a
   *  "…" menu of the header's own after the actions, so a page keeps one prominent button. */
  menu?: ReactNode
  back?: PageHeaderBackLink | PageHeaderBackAction
}

/** True while an element other than the whole page is fullscreen: the toolbar is outside it, so the head must render in place. */
function useContainerFullscreen(): boolean {
  const read = () => {
    const el = typeof document === 'undefined' ? null
      : document.fullscreenElement ?? (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
    return Boolean(el) && el !== document.documentElement
  }
  const [on, setOn] = useState(read)
  useEffect(() => {
    const sync = () => setOn(read())
    sync()
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])
  return on
}

/** The page-level heading block. It deliberately depends only on the kit and react-router. */
export function PageHeader({
  title,
  eyebrow,
  sub,
  meta,
  actions,
  menu,
  back,
  className,
  ...rest
}: PageHeaderProps) {
  const shellSlot = usePageHeaderSlot()
  const inFullscreen = useContainerFullscreen()
  const slot = inFullscreen ? null : shellSlot
  const set = slot?.set
  // A shell that draws the title itself (the toolbar) takes the head over; this component keeps only the back link.
  useLayoutEffect(() => {
    set?.({ title, eyebrow, sub, meta, actions, menu })
  }, [set, title, eyebrow, sub, meta, actions, menu])
  useLayoutEffect(() => () => set?.(null), [set])
  const backLink = back ? 'to' in back ? (
    <Link className={styles.back} to={back.to} aria-label={back.label} title={back.label}>
      <IconArrowLeft size={20} stroke={strokeFor(20)} aria-hidden="true" />
    </Link>
    ) : (
    <button type="button" className={styles.back} onClick={back.onClick} disabled={back.disabled} aria-label={back.label} title={back.label}>
      <IconArrowLeft size={20} stroke={strokeFor(20)} aria-hidden="true" />
    </button>
  ) : null
  if (slot) {
    if (!back) return null
    return (
      <header {...rest} className={clsx(styles.header, styles.backOnly, className)} data-page-header="slot">
        <div className={styles.copy}>{backLink}</div>
      </header>
    )
  }
  const hasMeta = meta !== null && meta !== undefined && meta !== false
  const hasMenu = menu !== null && menu !== undefined && menu !== false
  const hasActions = hasMenu || (actions !== null && actions !== undefined && actions !== false)
  return (
    <header
      {...rest}
      className={clsx(styles.header, className)}
      data-page-header="title-only"
    >
      <div className={styles.copy}>
        {backLink}
        <h1 className={styles.title}>{title}</h1>
      </div>
      {hasMeta || hasActions ? (
        <div className={styles.actions}>
          {hasMeta ? <div className={styles.meta} data-page-meta="">{meta}</div> : null}
          {actions}
          {hasMenu ? (
            <Menu trigger={<IconButton label="More actions" icon={<IconDots size={20} stroke={strokeFor(20)} />} />}>{menu}</Menu>
          ) : null}
        </div>
      ) : null}
    </header>
  )
}
