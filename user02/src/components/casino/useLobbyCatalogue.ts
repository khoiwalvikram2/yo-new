import { useEffect, useRef, useState } from 'react'
import { getCasinoCategories, getCasinoGames } from '@/lib/api/user'
import { mapConcurrent } from '@/lib/mapConcurrent'
import type { CasinoCardItem } from '@/types'
import { ALL_TAB, categoriesArgs, gamesArgs, hasMorePages, mapLobbyGame, orderCategoryNames, tabSlug, type LobbyKind, type LobbyTab } from './lobbyGrid'

/** One tab's games so far: the pages loaded, and whether Load more has another. */
export type Shelf = { items: CasinoCardItem[]; page: number; hasMore: boolean; loadingMore: boolean }

type Catalogue = {
  key: string
  allStatus: 'loading' | 'error' | 'ready'
  /** The admin's categories in tab order; null until the category list has been read. */
  names: string[] | null
  namesFailed: boolean
  settled: number
  failed: number
  shelves: Record<string, Shelf | undefined>
}

const fresh = (key: string): Catalogue => ({ key, allStatus: 'loading', names: null, namesFailed: false, settled: 0, failed: 0, shelves: {} })

const mapGames = (data: unknown): CasinoCardItem[] =>
  (Array.isArray(data) ? data : []).map(mapLobbyGame).filter((item): item is CasinoCardItem => item !== null)

/** Appends a page, leaving out games already on the shelf (a catalogue that shifts between pages repeats some). */
const append = (items: CasinoCardItem[], page: CasinoCardItem[]) => {
  const seen = new Set(items.map(item => item.gameId))
  return [...items, ...page.filter(item => !seen.has(item.gameId))]
}

/**
 * The lobby's tabs and each tab's pages (owner 2026-12-28, "D · Tabs + Grid"). Every scope (lobby, providers, a
 * retry) reads the category list, the All page and each category's first page, three at a time; a category with no
 * games is no tab unless it is `keepSlug` (the tab the player is on, emptied by the provider filter). An answer from
 * an older scope is dropped. Effects are keyed, so React's development double run and re-runs ask nothing twice.
 * `sections` are the rows the All tab lists, one a category with games, in tab order (owner 2026-12-28: "jaise phle
 * category waise game show hote the"). Until every category has answered they are only the unbroken run of answered
 * ones from the top, so a late answer never pushes a row down.
 */
export function useLobbyCatalogue(kind: LobbyKind, providers: string[], keepSlug: string | null): {
  status: 'loading' | 'error' | 'ready'
  tabsReady: boolean
  tabs: LobbyTab[]
  sections: LobbyTab[]
  shelves: Record<string, Shelf | undefined>
  loadMore: (slug: string) => void
  retry: () => void
} {
  const [reloadToken, setReloadToken] = useState(0)
  const key = JSON.stringify([kind, [...providers].sort(), reloadToken])
  const [state, setState] = useState<Catalogue>(() => fresh(key))
  const generation = useRef(0)
  const startedKey = useRef<string | null>(null)
  const inFlight = useRef(new Set<string>())

  useEffect(() => {
    if (startedKey.current === key) return
    startedKey.current = key
    const gen = ++generation.current
    const current = () => generation.current === gen
    const update = (change: (previous: Catalogue) => Catalogue) => { if (current()) setState(previous => (previous.key === key ? change(previous) : previous)) }
    const firstPage = (items: CasinoCardItem[], meta: { hasMore?: boolean; total?: number } | undefined): Shelf =>
      ({ items, page: 1, hasMore: items.length > 0 && hasMorePages(meta, items.length), loadingMore: false })
    setState(fresh(key))

    getCasinoGames(gamesArgs(kind, null, 1, providers)).then(
      res => { const items = mapGames(res?.data); update(previous => ({ ...previous, allStatus: 'ready', shelves: { ...previous.shelves, [ALL_TAB]: firstPage(items, res?.meta) } })) },
      () => update(previous => ({ ...previous, allStatus: 'error' })),
    )

    void (async () => {
      let names: string[]
      try {
        const res = await getCasinoCategories(categoriesArgs(kind))
        names = orderCategoryNames(kind, Array.isArray(res?.data) ? res.data : [])
      } catch {
        update(previous => ({ ...previous, names: [], namesFailed: true }))
        return
      }
      update(previous => ({ ...previous, names }))
      await mapConcurrent(names, 3, async name => {
        if (!current()) return
        const slug = tabSlug(name)
        try {
          const res = await getCasinoGames(gamesArgs(kind, name, 1, providers))
          const items = mapGames(res?.data)
          update(previous => ({ ...previous, settled: previous.settled + 1, shelves: { ...previous.shelves, [slug]: firstPage(items, res?.meta) } }))
        } catch {
          update(previous => ({ ...previous, settled: previous.settled + 1, failed: previous.failed + 1 }))
        }
      })
    })()

    // No cleanup: nothing here can be cancelled, and keeping startedKey means StrictMode's second run and a re-render
    // with an equal providers array ask nothing again (the generation check still drops an older scope's answers).
  }, [key, kind, providers])

  const live = state.key === key ? state : fresh(key)
  const names = live.names ?? []
  const tabsReady = live.names !== null && live.settled >= names.length
  const everyCategoryFailed = live.namesFailed || (tabsReady && names.length > 0 && live.failed === names.length)
  const tabs: LobbyTab[] = [{ slug: ALL_TAB, name: 'All', kind: 'all' }]
  for (const name of names) {
    const slug = tabSlug(name)
    const shelf = live.shelves[slug]
    if (shelf && (shelf.items.length > 0 || slug === keepSlug)) tabs.push({ slug, name, kind: 'category' })
  }
  const sections: LobbyTab[] = []
  for (const name of names) {
    const slug = tabSlug(name)
    const shelf = live.shelves[slug]
    if (!shelf && !tabsReady) break
    if (shelf && shelf.items.length > 0) sections.push({ slug, name, kind: 'category' })
  }
  // The All page is only the grid for a lobby with no category rows: its failure is an error there, not while rows show.
  const allFailed = live.allStatus === 'error'
  const status = everyCategoryFailed || (allFailed && tabsReady && sections.length === 0)
    ? 'error'
    : allFailed ? (tabsReady ? 'ready' : 'loading') : live.allStatus

  const loadMore = (slug: string) => {
    if (state.key !== key) return
    const shelf = state.shelves[slug]
    if (!shelf || !shelf.hasMore || shelf.loadingMore) return
    const category = slug === ALL_TAB ? null : names.find(name => tabSlug(name) === slug)
    if (category === undefined) return
    const gen = generation.current
    const flight = `${gen}:${slug}`
    if (inFlight.current.has(flight)) return
    inFlight.current.add(flight)
    const page = shelf.page + 1
    const write = (change: (previous: Shelf) => Shelf) => {
      if (generation.current !== gen) return
      setState(previous => {
        const target = previous.key === key ? previous.shelves[slug] : undefined
        return target ? { ...previous, shelves: { ...previous.shelves, [slug]: change(target) } } : previous
      })
    }
    write(previous => ({ ...previous, loadingMore: true }))
    getCasinoGames(gamesArgs(kind, category, page, providers)).then(
      res => {
        const items = mapGames(res?.data)
        write(previous => {
          const merged = append(previous.items, items)
          return { items: merged, page, hasMore: items.length > 0 && hasMorePages(res?.meta, merged.length), loadingMore: false }
        })
      },
      () => write(previous => ({ ...previous, loadingMore: false })),
    ).finally(() => inFlight.current.delete(flight))
  }

  return { status, tabsReady, tabs, sections, shelves: live.shelves, loadMore, retry: () => setReloadToken(token => token + 1) }
}
