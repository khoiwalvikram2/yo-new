import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCasinoGames } from '@/lib/api/user'

export type CrashGame = { id: string; gameId: string; title: string; provider: string; image: string }

/**
 * The admin's usual name for the list (gw's fallback): used only when no active category has the Crash zone type,
 * so a whitelabel that already keeps a "Crash Games" category gets the section without changing it.
 */
export const CRASH_FALLBACK_CATEGORY = 'crash-games'
export const CRASH_PAGE_SIZE = 20

type Source = { categoryType: 'CRASH' } | { category: string }
type Page = { games: CrashGame[]; total: number | null; hasMore: boolean }

/**
 * The home page Crash Zone's games: the admin's Crash zone categories, then the `crash-games` category, else none.
 * The section is optional, so a first page that fails or comes back empty leaves it out (no error, no skeleton);
 * only a later page ("See all") reports a failure with a retry.
 */
export function useCrashGames() {
  const { t } = useTranslation()
  const [items, setItems] = useState<CrashGame[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const source = useRef<Source>({ categoryType: 'CRASH' })
  const page = useRef(0)
  const busy = useRef(false)
  const generation = useRef(0)

  const fetchPage = useCallback(async (nextPage: number): Promise<Page> => {
    const response = await getCasinoGames({ ...source.current, page: nextPage, limit: CRASH_PAGE_SIZE })
    if (!Array.isArray(response?.data) || Number(response?.meta?.code ?? 200) >= 400) throw new Error('Crash games request failed')
    const games = response.data.flatMap((game): CrashGame[] => {
      if (!game?.id || !game?.gameId) return []
      return [{
        id: String(game.id), gameId: String(game.gameId),
        title: String(game.title || t('nova.genericGame')),
        provider: String(game.provider || t('nova.genericProvider')),
        image: String(game.imageUrl || ''),
      }]
    })
    const reported = Number(response.meta?.total)
    return { games, total: Number.isFinite(reported) ? reported : null, hasMore: games.length > 0 && response.meta?.hasMore === true }
  }, [t])

  const load = useCallback(async (nextPage: number, requestGeneration: number) => {
    if (busy.current) return
    busy.current = true
    setLoading(true)
    setError(null)
    try {
      let result: Page
      if (nextPage === 1) {
        source.current = { categoryType: 'CRASH' }
        result = await fetchPage(1).catch(() => ({ games: [], total: 0, hasMore: false }))
        if (result.games.length === 0) {
          source.current = { category: CRASH_FALLBACK_CATEGORY }
          result = await fetchPage(1).catch(() => ({ games: [], total: 0, hasMore: false }))
        }
      } else {
        result = await fetchPage(nextPage)
      }
      if (generation.current !== requestGeneration) return
      setItems(previous => {
        const unique = new Map((nextPage === 1 ? [] : previous).map(game => [game.id, game]))
        for (const game of result.games) if (!unique.has(game.id)) unique.set(game.id, game)
        return [...unique.values()]
      })
      if (result.total !== null) setTotal(result.total)
      page.current = nextPage
      setHasMore(result.hasMore)
    } catch {
      if (generation.current === requestGeneration) setError(t('nova.casinoLoadError'))
    } finally {
      if (generation.current === requestGeneration) {
        busy.current = false
        setLoading(false)
      }
    }
  }, [fetchPage, t])

  useEffect(() => {
    const current = ++generation.current
    page.current = 0
    busy.current = false
    setItems([])
    setTotal(null)
    setHasMore(false)
    void load(1, current)
    return () => { generation.current = current + 1 }
  }, [load])

  const loadMore = useCallback(() => { if (hasMore) void load(page.current + 1, generation.current) }, [hasMore, load])
  const retry = useCallback(() => { void load(page.current + 1, generation.current) }, [load])
  return { items, total, loading, error, hasMore, loadMore, retry }
}
