import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getCasinoGames } from '@/lib/api/user'
import type { CasinoCardItem } from '@/types'
import { gamesArgs, hasMorePages, mapLobbyGame, type LobbyKind } from './lobbyGrid'

type Results = {
  key: string
  status: 'loading' | 'error' | 'ready'
  results: CasinoCardItem[]
  meta: { hasMore?: boolean; total?: number } | undefined
  page: number
  loadingMore: boolean
}

const DEBOUNCE_MS = 300
const queryOf = (search: string) => new URLSearchParams(search).get('q') || ''
const mapGames = (data: unknown): CasinoCardItem[] =>
  (Array.isArray(data) ? data : []).map(mapLobbyGame).filter((item): item is CasinoCardItem => item !== null)

/**
 * The lobby search. The query lives in ?q= (seeded from it, written back with replace, and it follows a ?q= changed
 * from outside, such as the back button). Typing waits 300ms; every page asks for PAGE_SIZE games with the lobby's
 * own arguments and providers. An answer to an older query, lobby or provider set is dropped.
 */
export function useLobbySearch(kind: LobbyKind, providers: string[]): {
  query: string
  setQuery: (q: string) => void
  clear: () => void
  active: boolean
  status: 'idle' | 'loading' | 'error' | 'ready'
  results: CasinoCardItem[]
  total: number | null
  hasMore: boolean
  loadingMore: boolean
  loadMore: () => void
  retry: () => void
} {
  const location = useLocation()
  const navigate = useNavigate()
  const [query, setQuery] = useState(() => queryOf(location.search))
  const [retryToken, setRetryToken] = useState(0)
  const [state, setState] = useState<Results>({ key: '', status: 'loading', results: [], meta: undefined, page: 1, loadingMore: false })
  const urlQuery = useRef(queryOf(location.search))
  // The write-back reads the location of the latest render, but runs only when the query changes: following the
  // location too would undo a ?q= the back button just restored.
  const latestLocation = useRef(location)
  latestLocation.current = location
  const generation = useRef(0)
  const startedKey = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<string | null>(null)
  const latestProviders = useRef(providers)
  latestProviders.current = providers

  const q = query.trim()
  const key = q ? JSON.stringify([q, kind, [...providers].sort(), retryToken]) : ''

  // Follow ?q= when it changes from outside; our own writes are remembered in urlQuery, so they are not read back.
  useEffect(() => {
    const next = queryOf(location.search)
    if (next === urlQuery.current) return
    urlQuery.current = next
    setQuery(next)
  }, [location.search])

  useEffect(() => {
    const { pathname, search: current } = latestLocation.current
    if (queryOf(current) === q) return
    urlQuery.current = q
    const params = new URLSearchParams(current)
    if (q) params.set('q', q)
    else params.delete('q')
    const search = params.toString()
    navigate({ pathname, search: search ? `?${search}` : '' }, { replace: true })
  }, [q, navigate])

  useEffect(() => {
    if (!key || startedKey.current === key) return
    startedKey.current = key
    const gen = ++generation.current
    if (timer.current) clearTimeout(timer.current)
    setState({ key, status: 'loading', results: [], meta: undefined, page: 1, loadingMore: false })
    timer.current = setTimeout(() => {
      timer.current = null
      getCasinoGames({ ...gamesArgs(kind, null, 1, latestProviders.current), search: q }).then(
        res => { if (generation.current === gen) setState({ key, status: 'ready', results: mapGames(res?.data), meta: res?.meta, page: 1, loadingMore: false }) },
        () => { if (generation.current === gen) setState({ key, status: 'error', results: [], meta: undefined, page: 1, loadingMore: false }) },
      )
    }, DEBOUNCE_MS)
    return () => {
      startedKey.current = null
      if (timer.current) { clearTimeout(timer.current); timer.current = null }
    }
  }, [key, kind, q])

  const live = key && state.key === key ? state : null
  const results = live?.results ?? []
  const hasMore = live?.status === 'ready' && results.length > 0 && hasMorePages(live.meta, results.length)

  const loadMore = () => {
    if (!live || !hasMore || live.loadingMore) return
    const gen = generation.current
    const flight = `${gen}:${live.page + 1}`
    if (inFlight.current === flight) return
    inFlight.current = flight
    const page = live.page + 1
    const write = (change: (previous: Results) => Results) => {
      if (generation.current === gen) setState(previous => (previous.key === key ? change(previous) : previous))
    }
    write(previous => ({ ...previous, loadingMore: true }))
    getCasinoGames({ ...gamesArgs(kind, null, page, providers), search: q }).then(
      res => {
        const items = mapGames(res?.data)
        write(previous => {
          const seen = new Set(previous.results.map(item => item.gameId))
          const merged = [...previous.results, ...items.filter(item => !seen.has(item.gameId))]
          return { ...previous, results: merged, meta: items.length > 0 ? res?.meta : { hasMore: false }, page, loadingMore: false }
        })
      },
      () => write(previous => ({ ...previous, loadingMore: false })),
    ).finally(() => { if (inFlight.current === flight) inFlight.current = null })
  }

  return {
    query,
    setQuery,
    clear: () => setQuery(''),
    active: q.length > 0,
    status: !q ? 'idle' : live ? live.status : 'loading',
    results,
    total: typeof live?.meta?.total === 'number' ? live.meta.total : null,
    hasMore,
    loadingMore: live?.loadingMore ?? false,
    loadMore,
    retry: () => setRetryToken(token => token + 1),
  }
}
