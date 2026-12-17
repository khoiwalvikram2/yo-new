import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { IconChevronRight } from '@tabler/icons-react'
import { useOptionalBadgeCount } from '@/shared/services/badgeService'
import { formatBadgeCount } from '@/ui/components/badgeCount'
import { hardNavigateIfLeavingSportsEvent } from '../navClick'
import type { NavIcon, ShellBadgeKey } from '../shellTypes'
import { PINNED_KEY, currentRowId, type NavModel, type NavRow } from './navModel'
import styles from './Sidebar.module.css'

export interface SidebarNavProps {
  model: NavModel
  /** the page in view (useShownSection().activeTo) */
  activeTo: string | null
  /** the group of the page in view: open, with Pinned, after every navigation */
  currentGroupKey: string | null
  onNavigate?: () => void
}

function Count({ badgeKey }: { badgeKey: ShellBadgeKey | null }) {
  const text = formatBadgeCount(useOptionalBadgeCount(badgeKey))
  return text === null ? null : <span className={styles.count}>{text}</span>
}

function RowLink({ row, current, onNavigate }: { row: NavRow; current: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation()
  const Icon = row.icon
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (hardNavigateIfLeavingSportsEvent(event, pathname, row.to)) return
    onNavigate?.()
  }
  return (
    <Link to={row.to} className={styles.row} aria-current={current ? 'page' : undefined} data-row="" onClick={onClick}>
      <Icon aria-hidden="true" />
      <span className={styles.label}>{row.label}</span>
      <Count badgeKey={row.badgeKey} />
    </Link>
  )
}

interface GroupProps {
  id: string
  title: string
  /** Pinned has none */
  Icon?: NavIcon
  open: boolean
  badgeKey: ShellBadgeKey | null
  onToggle: () => void
  children: ReactNode
}

function Group({ id, title, Icon, open, badgeKey, onToggle, children }: GroupProps) {
  const rowsId = `sidebar-group-${id}`
  return (
    <div>
      <button type="button" className={styles.heading} aria-expanded={open} aria-controls={rowsId} onClick={onToggle}>
        {Icon ? <Icon aria-hidden="true" /> : null}
        <span className={styles.title}>{title}</span>
        {open ? null : <Count badgeKey={badgeKey} />}
        <span className={styles.chevron} aria-hidden="true">
          <IconChevronRight stroke={2} />
        </span>
      </button>
      <div id={rowsId} className={styles.rows} hidden={!open}>
        {children}
      </div>
    </div>
  )
}

interface OpenState {
  /** the navigation this state belongs to: a new page reopens Pinned and its own group */
  at: string
  open: ReadonlySet<string>
}

const defaultOpen = (groupKey: string | null) => new Set(groupKey ? [PINNED_KEY, groupKey] : [PINNED_KEY])

/** Places the ink capsule on the current row, the soft one under the pointer, and the fade while more is below. */
function useCapsules(deps: unknown[]) {
  const navRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const capsuleRef = useRef<HTMLSpanElement>(null)
  const hoverRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const nav = navRef.current
    const list = listRef.current
    const capsule = capsuleRef.current
    if (!nav || !list || !capsule) return
    let frame = 0
    const place = () => {
      const row = nav.querySelector<HTMLElement>('a[aria-current="page"]')
      nav.toggleAttribute('data-more', nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1)
      if (!row) {
        capsule.style.opacity = '0'
        return
      }
      capsule.style.transform = `translateY(${row.offsetTop}px)`
      capsule.style.height = `${row.offsetHeight}px`
      capsule.style.opacity = '1'
      // the first placement does not slide in from the top
      if (!capsule.hasAttribute('data-ready')) frame = requestAnimationFrame(() => capsule.setAttribute('data-ready', ''))
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(list)
    observer?.observe(nav)
    const onScroll = () => nav.toggleAttribute('data-more', nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1)
    nav.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      nav.removeEventListener('scroll', onScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-place whenever the rows or the current page change
  }, deps)

  const onPointerOver = (event: PointerEvent<HTMLElement>) => {
    const hover = hoverRef.current
    if (!hover || event.pointerType !== 'mouse') return
    const row = (event.target as Element).closest<HTMLElement>('a[data-row]')
    if (!row || row.getAttribute('aria-current') === 'page') {
      hover.style.opacity = '0'
      return
    }
    hover.style.transform = `translateY(${row.offsetTop}px)`
    hover.style.height = `${row.offsetHeight}px`
    hover.style.opacity = '1'
  }
  const onPointerLeave = () => {
    if (hoverRef.current) hoverRef.current.style.opacity = '0'
  }

  return { navRef, listRef, capsuleRef, hoverRef, onPointerOver, onPointerLeave }
}

/** Pinned, then the section groups. Only Pinned and the current page's group are open after a navigation. */
export function SidebarNav({ model, activeTo, currentGroupKey, onNavigate }: SidebarNavProps) {
  const at = `${activeTo ?? ''}|${currentGroupKey ?? ''}`
  const [state, setState] = useState<OpenState>(() => ({ at, open: defaultOpen(currentGroupKey) }))
  let open = state.open
  if (state.at !== at) {
    open = defaultOpen(currentGroupKey)
    setState({ at, open })
  }
  const toggle = (key: string) =>
    setState((previous) => {
      const next = new Set(previous.open)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return { at: previous.at, open: next }
    })

  const currentId = currentRowId(model, activeTo, open)
  const capsules = useCapsules([model, currentId, open])

  return (
    <nav
      ref={capsules.navRef}
      className={styles.nav}
      aria-label="Pages"
      onPointerOver={capsules.onPointerOver}
      onPointerLeave={capsules.onPointerLeave}
    >
      <span ref={capsules.capsuleRef} className={styles.capsule} aria-hidden="true" />
      <span ref={capsules.hoverRef} className={styles.hover} aria-hidden="true" />
      <div ref={capsules.listRef}>
        {model.pinned.length > 0 ? (
          <Group id={PINNED_KEY} title="Pinned" open={open.has(PINNED_KEY)} badgeKey={null} onToggle={() => toggle(PINNED_KEY)}>
            {model.pinned.map((row) => (
              <RowLink key={row.id} row={row} current={row.id === currentId} onNavigate={onNavigate} />
            ))}
          </Group>
        ) : null}
        {model.groups.map((group) => (
          <Group key={group.key} id={group.key} title={group.title} Icon={group.icon} open={open.has(group.key)} badgeKey={group.badgeKey}
            onToggle={() => toggle(group.key)}>
            {group.entries.map((entry) =>
              entry.kind === 'heading' ? (
                <p key={entry.id} className={styles.subheading}>{entry.label}</p>
              ) : (
                <RowLink key={entry.row.id} row={entry.row} current={entry.row.id === currentId} onNavigate={onNavigate} />
              ),
            )}
          </Group>
        ))}
      </div>
    </nav>
  )
}
