import { useLayoutEffect, useRef } from 'react'
import { IconLayoutSidebar } from '@tabler/icons-react'
import { IconButton } from '@/ui/components/IconButton'
import { MenuSeparator } from '@/ui/components/Menu'
import type { PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'
import type { ShellSection } from '../shellTypes'
import { LivePill } from './LivePill'
import { MoreMenu } from './MoreMenu'
import { useNextShell } from './shellApi'
import styles from './Toolbar.module.css'

export interface ToolbarProps {
  /** the page's title and actions, handed over by its PageHeader; null while a page has none */
  page: PageHeaderSlotValue | null
  /** the current nav row's label: the title for a page that sets no head of its own */
  fallbackTitle?: string
  /** the user's navigation and the page in view, for the More menu */
  sections?: readonly ShellSection[]
  activeTo?: string | null
  /** id of the drawer the toggle opens (under 1024px) */
  controls?: string
}

/** Publishes the toolbar's rendered height on <main> as --shell-toolbar-h, for what sticks below it. */
function usePublishHeight(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current
    const main = el?.parentElement
    if (!el || !main) return undefined
    const publish = () => {
      const height = el.getBoundingClientRect().height
      if (height > 0) main.style.setProperty('--shell-toolbar-h', `${Math.round(height)}px`)
    }
    publish()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(publish)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
}

/** The mockup's top row: sidebar toggle, title with its small line, the Live pill, the page's actions, the More menu
 *  (the page's own menu items first, then the shell's tools). */
export function Toolbar({ page, fallbackTitle, sections = [], activeTo = null, controls }: ToolbarProps) {
  const { sidebarOpen, toggleSidebar } = useNextShell()
  const ref = useRef<HTMLElement>(null)
  usePublishHeight(ref)
  const title = page?.title ?? fallbackTitle
  const second = page?.eyebrow ?? page?.sub
  return (
    <header ref={ref} className={styles.toolbar} data-shell-toolbar="">
      <div className={styles.row}>
      <IconButton className={styles.tile} label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={sidebarOpen}
        aria-controls={controls} icon={<IconLayoutSidebar size={20} stroke={1.8} />} onClick={toggleSidebar} />
      <div className={styles.title}>
        {title ? <h1 className={styles.h1}>{title}</h1> : null}
        {second ? <p className={styles.sub}>{second}</p> : null}
      </div>
      <span className={styles.grow} />
      <LivePill />
      <span className={styles.grow} />
      {page?.meta || page?.actions ? (
        <div className={styles.page}>
          {page.meta ? <div className={styles.meta}>{page.meta}</div> : null}
          {page.actions ? <div className={styles.actions}>{page.actions}</div> : null}
        </div>
      ) : null}
      <MoreMenu extra={page?.menu ? <>{page.menu}<MenuSeparator /></> : undefined} sections={sections} activeTo={activeTo} />
      </div>
    </header>
  )
}
