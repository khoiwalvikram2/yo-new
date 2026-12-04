import type { ReactNode } from 'react'
import { FloatingFocusManager } from '@floating-ui/react'
import { IconSearch } from '@tabler/icons-react'
import clsx from 'clsx'
import type { NavDrawerApi } from '../useNavDrawer'
import type { NavModel } from './navModel'
import { SidebarAccount } from './SidebarAccount'
import { SidebarBrand } from './SidebarBrand'
import { SidebarNav } from './SidebarNav'
import styles from './Sidebar.module.css'

export interface SidebarProps {
  model: NavModel
  activeTo: string | null
  currentGroupKey: string | null
  /** under 1024px the sidebar is this drawer (useNavDrawer); on wider screens drawer.isDrawer is false */
  drawer: NavDrawerApi
  /** wide screens: the toolbar's toggle has hidden it */
  hidden: boolean
  onSearch: () => void
}

function Frame({ drawer, hidden, children }: { drawer: NavDrawerApi; hidden: boolean; children: ReactNode }) {
  const { isDrawer, open, setOpen, context, drawerRef, getDrawerProps } = drawer
  const className = clsx(styles.sidebar, isDrawer ? [styles.drawer, open && styles.open] : hidden && styles.hidden)
  if (!isDrawer) {
    return <aside className={className} aria-label="Navigation">{children}</aside>
  }
  return (
    <>
      {/* a sibling, never inside: the drawer's transform would pin a fixed scrim to the drawer */}
      <div className={clsx(styles.scrim, open && styles.scrimOn)} aria-hidden="true" onClick={() => setOpen(false)} />
      <FloatingFocusManager context={context} disabled={!open} modal initialFocus={0} returnFocus>
        <aside ref={drawerRef} className={className} {...getDrawerProps()}>
          {children}
        </aside>
      </FloatingFocusManager>
    </>
  )
}

/** The new shell's floating sidebar (spec 5.7, the brand mockup): whitelabel, Search, Pinned and groups, account. */
export function Sidebar({ model, activeTo, currentGroupKey, drawer, hidden, onSearch }: SidebarProps) {
  return (
    <Frame drawer={drawer} hidden={hidden}>
      <SidebarBrand />
      <button type="button" className={styles.search} aria-label="Search, Command K" onClick={onSearch}>
        <IconSearch stroke={1.7} aria-hidden="true" />
        <span>Search</span>
        <kbd aria-hidden="true">⌘K</kbd>
      </button>
      <SidebarNav model={model} activeTo={activeTo} currentGroupKey={currentGroupKey} onNavigate={() => drawer.setOpen(false)} />
      <SidebarAccount />
    </Frame>
  )
}
