import type { CSSProperties, MouseEvent } from 'react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import clsx from 'clsx'
import { useAuthStore } from '@/shared/core/authStore'
import { useSupportPermissionSync } from '@/shared/core/useSupportPermissionSync'
import { useBreakpoint } from '@/shared/hooks/useBreakpoint'
import { badgeService, useBadgeStore } from '@/shared/services/badgeService'
import { GlobalSearch } from '@/shared/ui/GlobalSearch'
import { useSidebarStore } from '@/state/sidebarStore'
import { PageHeaderSlotContext, type PageHeaderSlot, type PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'
import type { AppShellProps } from '../AppShell'
import { PageEyebrowProvider } from '../PageEyebrowContext'
import { MAIN_CONTENT_ID, NAV_DRAWER_ID } from '../shellIds'
import { ToolRailShownContext } from '../toolRailShown'
import { useSearchHotkey } from '../topbar/useSearchHotkey'
import { useNavDrawer } from '../useNavDrawer'
import { useShellMainBox } from '../useShellMainBox'
import { useShellNavigation } from '../useShellNavigation'
import { useShownSection } from '../useShownSection'
import { buildNavModel, groupOf } from './navModel'
import { NextShellContext, type NextShellApi } from './shellApi'
import { Sidebar } from './Sidebar'
import { Toolbar } from './Toolbar'
import styles from './NextShell.module.css'

/** The toolbar's height until it has been measured (Toolbar then keeps the property up to date). */
const TOOLBAR_H_FALLBACK = { '--shell-toolbar-h': '64px' } as CSSProperties

export const SIDEBAR_HIDDEN_KEY = 'gw.admin.sidebarHidden'

function readHidden(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}

function writeHidden(hidden: boolean) {
  try {
    localStorage.setItem(SIDEBAR_HIDDEN_KEY, hidden ? '1' : '0')
  } catch {
    // the choice lasts for this visit only
  }
}

/** Badge polling for non-agents, as the classic shell does it. */
function useBadgePolling() {
  const isAgent = useAuthStore((s) => s.isAgent())
  useEffect(() => {
    if (isAgent) return
    const deferred = setTimeout(() => badgeService.startPolling(), 500)
    return () => {
      clearTimeout(deferred)
      badgeService.stopPolling()
      // the next sign-in (maybe another whitelabel) must not see these figures
      useBadgeStore.getState().reset()
    }
  }, [isAgent])
}

/**
 * The new admin shell (spec 5.7, the brand mockup): a floating glass sidebar, and the content column where the
 * toolbar sits sticky at the top of <main id="main-content">, the one scroll container. Pages hand their title
 * and actions to the toolbar through the PageHeader slot. Same props and duties as the classic AppShell.
 */
export function NextShell({ banner, overlay, children }: AppShellProps) {
  useSupportPermissionSync()
  useBadgePolling()
  const { isSmallScreen } = useBreakpoint()
  const location = useLocation()

  const sections = useShellNavigation()
  const favourites = useSidebarStore((state) => state.favorites)
  const model = useMemo(() => buildNavModel(sections, favourites), [sections, favourites])
  const { shownKey, activeTo } = useShownSection(location.pathname, sections)
  // A page in a group opens that group; a page only in Pinned (the dashboard) opens none; a page with no row
  // keeps the group the shell resolved for it (a /sports/... page opens Gaming).
  const currentGroup = activeTo !== null ? groupOf(model, activeTo) : model.groups.find((group) => group.key === shownKey)
  const activeRow = activeTo === null ? undefined : sections.flatMap((section) => section.rows).find((row) => row.to === activeTo)
  const pageEyebrow = activeRow?.eyebrow ?? currentGroup?.title ?? null

  const drawer = useNavDrawer({ isDrawer: isSmallScreen, navigationKey: location.key })
  const { open: drawerOpen, setOpen: setDrawerOpen } = drawer
  const [hidden, setHidden] = useState(readHidden)
  const sidebarOpen = isSmallScreen ? drawerOpen : !hidden

  const toggleSidebar = useCallback(() => {
    if (!isSmallScreen) {
      setHidden((was) => {
        writeHidden(!was)
        return !was
      })
      return
    }
    // Opened after this click has finished: the drawer's outside-press check would otherwise take the same
    // click (on the toolbar, outside the drawer) as a reason to close again.
    if (drawerOpen) setDrawerOpen(false)
    else window.setTimeout(() => setDrawerOpen(true), 0)
  }, [isSmallScreen, drawerOpen, setDrawerOpen])

  const search = useSearchHotkey()
  const { open: searchOpen, setOpen: setSearchOpen } = search
  const openSearch = useCallback(() => {
    setDrawerOpen(false)
    setSearchOpen(true)
  }, [setDrawerOpen, setSearchOpen])
  // ⌘K opens the search straight from the hotkey; the drawer closes in the same frame.
  const wasSearchOpen = useRef(false)
  useLayoutEffect(() => {
    if (searchOpen && !wasSearchOpen.current) setDrawerOpen(false)
    wasSearchOpen.current = searchOpen
  }, [searchOpen, setDrawerOpen])

  const api = useMemo<NextShellApi>(() => ({ sidebarOpen, toggleSidebar, openSearch }), [sidebarOpen, toggleSidebar, openSearch])

  // The page's PageHeader hands its head to the toolbar. The slot object never changes, so a PageHeader's
  // layout effect that depends on it runs once per page, not on every shell render.
  const [page, setPage] = useState<PageHeaderSlotValue | null>(null)
  const slot = useMemo<PageHeaderSlot>(() => ({ set: setPage }), [])

  const mainRef = useRef<HTMLElement>(null)
  const skipToContent = (event: MouseEvent) => {
    event.preventDefault()
    mainRef.current?.focus()
  }
  useShellMainBox(mainRef)

  return (
    <PageEyebrowProvider value={pageEyebrow}>
      <NextShellContext.Provider value={api}>
        {/* data-shell-root: presses inside the shell are told apart from presses in a portaled layer */}
        <div className={styles.app} data-shell-root="" data-shell="next">
          <div className={styles.ambient} aria-hidden="true" />
          <a href={`#${MAIN_CONTENT_ID}`} className={styles.skip} onClick={skipToContent}>Skip to content</a>
          <Sidebar
            model={model}
            activeTo={activeTo}
            currentGroupKey={currentGroup?.key ?? null}
            drawer={drawer}
            hidden={!isSmallScreen && hidden}
            onSearch={openSearch}
          />
          <PageHeaderSlotContext.Provider value={slot}>
            <main ref={mainRef} id={MAIN_CONTENT_ID} tabIndex={-1} style={TOOLBAR_H_FALLBACK} className={clsx(styles.main, !isSmallScreen && !hidden && styles.besideSidebar)}>
              <Toolbar page={page} fallbackTitle={activeRow?.label} sections={sections} activeTo={activeTo}
                controls={isSmallScreen ? NAV_DRAWER_ID : undefined} />
              {banner}
              {children}
            </main>
          </PageHeaderSlotContext.Provider>
          {/* the More menu holds the Assistant at every width, so the floating launcher steps aside */}
          <ToolRailShownContext.Provider value>{overlay}</ToolRailShownContext.Provider>
          <GlobalSearch isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
        </div>
      </NextShellContext.Provider>
    </PageEyebrowProvider>
  )
}
