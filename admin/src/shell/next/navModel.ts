import type { TablerIcon } from '@tabler/icons-react'
import { IconBallFootball, IconCircleArrowDown, IconCircleArrowUp, IconLayoutGrid, IconUsers } from '@tabler/icons-react'
import { normalizePath } from '../paths'
import { resolveSavedViews } from '../savedViews'
import type { ShellBadgeKey, ShellRow, ShellSection } from '../shellTypes'

/** Spec 5.7: "Pinned", then at most six section groups. */
export const NAV_GROUP_LIMIT = 6
export const PINNED_KEY = 'pinned'

export interface NavRow {
  /** unique in the sidebar: Pinned rows and group rows can point at the same page */
  id: string
  to: string
  label: string
  icon: TablerIcon
  badgeKey: ShellBadgeKey | null
}

export type NavEntry = { kind: 'heading'; id: string; label: string } | { kind: 'row'; row: NavRow }

export interface NavGroup {
  /** the section key it comes from */
  key: string
  title: string
  /** shown on the heading while the group is closed */
  badgeKey: ShellBadgeKey | null
  entries: NavEntry[]
}

export interface NavModel {
  pinned: NavRow[]
  groups: NavGroup[]
}

/** The mockup's group names (spec 5.7: a section is a sidebar group). Other sections keep their own title. */
const GROUP_TITLES: Readonly<Record<string, string>> = {
  trading: 'Gaming',
  userManagement: 'People',
  marketing: 'Growth',
  finance: 'Finance',
  reporting: 'Reports',
  system: 'System',
}

/** Pages whose own waiting count shows on their row (the old panel showed only the Payments total). */
const ROW_BADGES: Readonly<Record<string, ShellBadgeKey>> = {
  '/payments/deposits': 'deposits',
  '/payments/withdrawal-requests': 'withdrawals',
}

/** The default Pinned pages after the dashboard, with the short names the mockup gives them. */
const PINNED_DEFAULTS: ReadonlyArray<{ to: string; label: string; icon: TablerIcon }> = [
  { to: '/payments/withdrawal-requests', label: 'Withdrawals', icon: IconCircleArrowUp },
  { to: '/payments/deposits', label: 'Deposits', icon: IconCircleArrowDown },
  { to: '/players', label: 'Players', icon: IconUsers },
  { to: '/sports/events', label: 'Sports', icon: IconBallFootball },
]

const DASHBOARD_SECTION = 'overview'

/** The dashboard row: the Analytics section's own, or the one moved to the top of Trading (it carries an eyebrow). */
const isDashboardRow = (row: ShellRow) => row.sectionKey === DASHBOARD_SECTION || row.eyebrow !== undefined

function navRow(row: ShellRow, idPrefix: string, overrides: Partial<NavRow> = {}): NavRow {
  return {
    id: `${idPrefix}|${row.id}`,
    to: row.to,
    label: row.label,
    icon: row.icon,
    badgeKey: ROW_BADGES[normalizePath(row.to)] ?? row.badgeKey,
    ...overrides,
  }
}

function groupEntries(section: ShellSection): NavEntry[] {
  const out: NavEntry[] = []
  for (const entry of section.entries) {
    if (entry.kind === 'row') {
      if (!isDashboardRow(entry.row)) out.push({ kind: 'row', row: navRow(entry.row, section.key) })
      continue
    }
    const rows = entry.rows.filter((row) => !isDashboardRow(row))
    if (rows.length === 0) continue
    out.push({ kind: 'heading', id: `${section.key}|${entry.id}`, label: entry.label })
    for (const row of rows) out.push({ kind: 'row', row: navRow(row, section.key) })
  }
  return out
}

function pinnedRows(sections: readonly ShellSection[], favourites: readonly string[]): NavRow[] {
  const all = sections.flatMap((section) => section.rows)
  const byPath = new Map<string, ShellRow>()
  for (const row of all) if (!byPath.has(normalizePath(row.to))) byPath.set(normalizePath(row.to), row)

  const pinned: NavRow[] = []
  const dashboard = all.find(isDashboardRow)
  if (dashboard) pinned.push(navRow(dashboard, PINNED_KEY, { label: 'Dashboard', icon: IconLayoutGrid }))
  for (const page of PINNED_DEFAULTS) {
    const found = byPath.get(page.to)
    if (found) pinned.push(navRow(found, PINNED_KEY, { label: page.label, icon: page.icon }))
  }
  const seen = new Set(pinned.map((r) => normalizePath(r.to)))
  for (const row of resolveSavedViews(favourites, sections)) {
    const path = normalizePath(row.to)
    if (seen.has(path)) continue
    seen.add(path)
    pinned.push(navRow(row, PINNED_KEY))
  }
  return pinned
}

/**
 * The sidebar's Pinned group and section groups (spec 5.7). Three navigation levels become two: each section is
 * a group, its sub-groups are small headings inside it. Groups past the sixth fold into the sixth under their
 * own heading, so nothing the user may open disappears. Pure.
 */
export function buildNavModel(sections: readonly ShellSection[], favourites: readonly string[]): NavModel {
  const groups: NavGroup[] = []
  for (const section of sections) {
    const entries = groupEntries(section)
    if (entries.length === 0) continue
    const title = GROUP_TITLES[section.key] ?? section.title
    if (groups.length < NAV_GROUP_LIMIT) {
      groups.push({ key: section.key, title, badgeKey: section.badgeKey, entries })
      continue
    }
    const last = groups[NAV_GROUP_LIMIT - 1]
    last.entries.push({ kind: 'heading', id: `${section.key}|group`, label: title }, ...entries)
    last.badgeKey ??= section.badgeKey
  }
  return { pinned: pinnedRows(sections, favourites), groups }
}

const samePage = (row: NavRow, activeTo: string) => normalizePath(row.to) === normalizePath(activeTo)

/** The group that holds the page, if any. */
export function groupOf(model: NavModel, activeTo: string | null): NavGroup | undefined {
  if (activeTo === null) return undefined
  return model.groups.find((group) => group.entries.some((entry) => entry.kind === 'row' && samePage(entry.row, activeTo)))
}

/** The one row the ink capsule sits on: the first shown row for the page, Pinned first. */
export function currentRowId(model: NavModel, activeTo: string | null, open: ReadonlySet<string>): string | null {
  if (activeTo === null) return null
  if (open.has(PINNED_KEY)) {
    const pinned = model.pinned.find((row) => samePage(row, activeTo))
    if (pinned) return pinned.id
  }
  for (const group of model.groups) {
    if (!open.has(group.key)) continue
    for (const entry of group.entries) if (entry.kind === 'row' && samePage(entry.row, activeTo)) return entry.row.id
  }
  return null
}
