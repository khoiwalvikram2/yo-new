import type { CasinoCardItem } from '@/types'

/**
 * The Casino / Slots lobby model, "D · Tabs + Grid" (owner 2026-12-28): what each lobby asks the user-backend for,
 * which categories become tabs and in what order, and how a game row becomes a card. Pure functions only; the hooks
 * beside this file own the requests.
 */

/** 'live' is /casino (Live Casino plus the admin's Casino tab), 'slots' is /slots. */
export type LobbyKind = 'live' | 'slots'

/** Games per request, for a tab's pages and for search. */
export const PAGE_SIZE = 24

export const ALL_TAB = 'all'
export const RECENT_TAB = 'recent'
export const LIKED_TAB = 'liked'

/** A category with one of these slugs would collide with the lobby's own tab, so it is no tab (its games stay in All). */
const RESERVED = new Set([ALL_TAB, RECENT_TAB, LIKED_TAB])

export type LobbyTab = { slug: string; name: string; kind: 'all' | 'category' | 'recent' | 'liked' }

/** A category's slug in ?cat=: today's row id, the lower-case name with runs of spaces as one '-'. */
export function tabSlug(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '-')
}

/** One user-backend game row as a card, with the field fallbacks the lobby has always used; null without a game id. */
export function mapLobbyGame(raw: unknown): CasinoCardItem | null {
  if (!raw || typeof raw !== 'object') return null
  const g = raw as Record<string, unknown>
  /** The first set field of these, as the old `a || b || c` chains read them. */
  const first = (...keys: string[]) => { for (const key of keys) { if (g[key]) return String(g[key]) } return '' }
  const gameId = first('gameId', 'game_id', 'id', 'externalId', 'gameID')
  if (!gameId) return null
  return {
    title: first('title', 'game_name', 'name', 'gameName') || 'Game',
    provider: first('provider_name', 'provider', 'vendorName', 'vendor') || 'Provider',
    imageUrl: first('imageUrl', 'thumbnail', 'thumbnailUrl', 'image', 'game_images', 'gameImages', 'imageUrlThumb') || '/dice-bg.svg',
    gameId,
    category: first('category', 'mainCategory'),
  }
}

/** The lobby's scope, as getCasinoCategories and getCasinoProviders take it. */
export function categoriesArgs(kind: LobbyKind): { liveOnly: true; includeCasinoTab: true } | { slotsOnly: true } {
  return kind === 'live' ? { liveOnly: true, includeCasinoTab: true } : { slotsOnly: true }
}

export function providersArgs(kind: LobbyKind): { liveOnly: true; includeCasinoTab: true } | { slotsOnly: true } {
  return categoriesArgs(kind)
}

/**
 * One page of games: All when `category` is null. No sort: the resolver drops it, so games keep the admin's order.
 * Casino asks liveFirst (owner 2026-12-28): in every category the live tables come first, then the table games.
 */
export function gamesArgs(kind: LobbyKind, category: string | null, page: number, providers: string[]): Record<string, unknown> {
  return {
    ...(kind === 'live' ? { liveOnly: true, includeCasinoTab: true, liveFirst: true } : { slots: true }),
    ...(category != null ? { category } : {}),
    page,
    limit: PAGE_SIZE,
    ...(providers.length > 0 ? { providers } : {}),
  }
}

const priority = (name: string) => {
  const n = name.toLowerCase()
  if (n.includes('featured')) return 0
  if (n.includes('top')) return 1
  return 2
}

/**
 * The category names that may become tabs, in tab order. Casino: without "slots", featured first, then top, then the
 * admin's order. Slots: by the admin's `order` (unset last), then the same priority. Blanks and reserved slugs go, and
 * of two names with one slug the first wins.
 */
export function orderCategoryNames(kind: LobbyKind, data: unknown[]): string[] {
  const seen = new Set<string>()
  const entries: { name: string; order: number }[] = []
  for (const entry of Array.isArray(data) ? data : []) {
    const rawName = typeof entry === 'string' ? entry : (entry as { name?: unknown } | null)?.name
    const name = typeof rawName === 'string' ? rawName.trim() : ''
    if (!name) continue
    if (kind === 'live' && name.toLowerCase() === 'slots') continue
    const slug = tabSlug(name)
    if (seen.has(slug) || RESERVED.has(slug)) continue
    seen.add(slug)
    const rawOrder = typeof entry === 'object' && entry ? (entry as { order?: unknown }).order : null
    entries.push({ name, order: typeof rawOrder === 'number' ? rawOrder : 9999 })
  }
  const sorted = kind === 'slots'
    ? [...entries].sort((a, b) => (a.order - b.order) || (priority(a.name) - priority(b.name)))
    : [...entries].sort((a, b) => priority(a.name) - priority(b.name))
  return sorted.map(entry => entry.name)
}

/** Whether a tab has another page: the backend says so, or fewer games are loaded than its total. */
export function hasMorePages(meta: { hasMore?: boolean; total?: number } | undefined, loaded: number): boolean {
  if (!meta) return false
  return meta.hasMore === true || (typeof meta.total === 'number' && loaded < meta.total)
}

/** A player's Recent or Liked games for this lobby: slots on Slots, the rest on Casino. */
export function forLobby(games: CasinoCardItem[], kind: LobbyKind): CasinoCardItem[] {
  return games.filter(game => ((game.category || '').toLowerCase() === 'slots') === (kind === 'slots'))
}

/** The tab to show for ?cat=: that tab when it exists, else All. */
export function pickTab(tabs: LobbyTab[], slug: string | null): string {
  return slug != null && tabs.some(tab => tab.slug === slug) ? slug : ALL_TAB
}
