/**
 * Match-odds snapshots for the player sites' match lists, read from the feed gateway's display path.
 *
 * Why: the odds socket (odds.cric01.com relay) only pushes markets that are active in the cric01 database, so a
 * site that imported other events (gamxstudio, 2026-12-15: Bhutan v Maldives, Uganda v Italy, ...) showed only
 * locks for them. The gateway's `/get-market-odds?snapshot_only=true` has a current quote for every feed market,
 * so the list polls this for rows the socket does not feed.
 *
 * Public and anonymous, like the sports list: codes are cleaned and capped, quotes are cached for a short window
 * and shared between overlapping requests, so many browsers cost the gateway one call per market per window.
 * No player token is forwarded: the gateway needs none.
 */
import { getAppConfig } from '../../../config/app.js'

export const MAX_SNAPSHOT_CODES = 60
/** A quote younger than this is served from memory. */
const FRESH_MS = 2_000
/** When the gateway fails, the last quote is still shown for this long; after that the row locks. */
const STALE_MS = 30_000
const MAX_ENTRIES = 5_000
const GATEWAY_TIMEOUT_MS = 5_000
/** Feed market codes look like "1.266839196"; allow the other id shapes the feed uses, nothing that needs escaping. */
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/

export type MarketSnapshot = Record<string, unknown> & { marketId: string }
type Entry = { at: number; market: MarketSnapshot | null }

export function cleanMarketCodes(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const codes = new Set<string>()
  for (const value of input) {
    if (typeof value !== 'string') continue
    const code = value.trim()
    if (!CODE_PATTERN.test(code) || code.includes('..')) continue
    codes.add(code)
    if (codes.size >= MAX_SNAPSHOT_CODES) break
  }
  return [...codes]
}

function marketCode(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const row = value as Record<string, unknown>
  return String(row.marketId ?? row.market_id ?? row.marketCode ?? '').trim()
}

export function createMarketOddsSnapshots(deps: { fetchMarkets: (codes: string[]) => Promise<unknown[]>; now?: () => number }) {
  const now = deps.now ?? Date.now
  const cache = new Map<string, Entry>()
  const inFlight = new Map<string, Promise<MarketSnapshot | null>>()
  /** After a failed gateway call a market is not asked again for one cache window. */
  const retryAfter = new Map<string, number>()

  function prune(at: number) {
    if (retryAfter.size > MAX_ENTRIES) retryAfter.clear()
    if (cache.size <= MAX_ENTRIES) return
    for (const [code, entry] of cache) if (at - entry.at > STALE_MS) cache.delete(code)
    // Still too many live entries: drop the oldest (Map keeps insertion order).
    for (const code of cache.keys()) {
      if (cache.size <= MAX_ENTRIES) break
      cache.delete(code)
    }
  }

  function load(codes: string[]) {
    const batch = deps.fetchMarkets(codes).then(rows => {
      const byCode = new Map<string, MarketSnapshot>()
      for (const row of Array.isArray(rows) ? rows : []) {
        const code = marketCode(row)
        if (code && codes.includes(code)) byCode.set(code, { ...(row as Record<string, unknown>), marketId: code })
      }
      const at = now()
      for (const code of codes) {
        cache.delete(code)
        cache.set(code, { at, market: byCode.get(code) ?? null })
        retryAfter.delete(code)
      }
      prune(at)
      return byCode
    })
    for (const code of codes) {
      const one = batch.then(
        byCode => byCode.get(code) ?? null,
        () => {
          retryAfter.set(code, now() + FRESH_MS)
          prune(now())
          const last = cache.get(code)
          return last && now() - last.at <= STALE_MS ? last.market : null
        },
      ).finally(() => { inFlight.delete(code) })
      inFlight.set(code, one)
    }
  }

  return {
    async get(input: unknown): Promise<MarketSnapshot[]> {
      const codes = cleanMarketCodes(input)
      if (codes.length === 0) return []
      const at = now()
      const missing = codes.filter(code => {
        const entry = cache.get(code)
        return !inFlight.has(code) && !(entry && at - entry.at < FRESH_MS) && !((retryAfter.get(code) ?? 0) > at)
      })
      if (missing.length > 0) load(missing)
      const cached = (code: string) => {
        const entry = cache.get(code)
        return entry && at - entry.at <= STALE_MS ? entry.market : null
      }
      const markets = await Promise.all(codes.map(code => inFlight.get(code) ?? Promise.resolve(cached(code))))
      return markets.filter((market): market is MarketSnapshot => market !== null)
    },
  }
}

/** The gateway's display read: cached socket quotes, never a bet-validation refresh. */
async function fetchGatewayMarkets(codes: string[]): Promise<unknown[]> {
  const config = getAppConfig()
  const base = String(config.upstreamApiBaseUrl || '').replace(/\/+$/, '')
  const path = config.sportsApiMarketOddsPath || '/get-market-odds'
  if (!base) return []
  const url = new URL(path.startsWith('/') ? `${base}${path}` : `${base}/${path}`)
  url.searchParams.set('market_ids', codes.join(','))
  url.searchParams.set('snapshot_only', 'true')
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Odds gateway answered ${response.status}`)
  const payload = (await response.json()) as { data?: unknown }
  return Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? (payload as unknown[]) : []
}

export const marketOddsSnapshots = createMarketOddsSnapshots({ fetchMarkets: fetchGatewayMarkets })
