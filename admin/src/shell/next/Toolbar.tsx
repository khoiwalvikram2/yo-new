import { IconLayoutSidebar } from '@tabler/icons-react'
import { IconButton } from '@/ui/components/IconButton'
import type { PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'
import { LivePill } from './LivePill'
import { MoreMenu } from './MoreMenu'
import { useNextShell } from './shellApi'
import styles from './Toolbar.module.css'

export interface ToolbarProps {
  /** the page's title and actions, handed over by its PageHeader; null while a page has none */
  page: PageHeaderSlotValue | null
}

/** The mockup's top row: sidebar toggle, title with its small line, the Live pill, the page's actions, the More menu. */
export function Toolbar({ page }: ToolbarProps) {
  const { sidebarOpen, toggleSidebar } = useNextShell()
  const second = page?.eyebrow ?? page?.sub
  return (
    <header className={styles.toolbar} data-shell-toolbar="">
      <IconButton className={styles.tile} label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={sidebarOpen}
        icon={<IconLayoutSidebar size={20} stroke={1.8} />} onClick={toggleSidebar} />
      <div className={styles.title}>
        <h1 className={styles.h1}>{page?.title}</h1>
        {second ? <p className={styles.sub}>{second}</p> : null}
      </div>
      <span className={styles.grow} />
      <LivePill />
      <span className={styles.grow} />
      {page?.meta ? <div className={styles.meta}>{page.meta}</div> : null}
      {page?.actions ? <div className={styles.actions}>{page.actions}</div> : null}
      <MoreMenu />
    </header>
  )
}
