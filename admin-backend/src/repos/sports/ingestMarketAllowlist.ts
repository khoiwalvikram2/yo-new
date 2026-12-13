/** Provider `marketName` values allowed for sports DB ingestion (trimmed, case-insensitive, spaces collapsed). */
const ALLOWED_NORMALIZED = new Set(['match odds'])

export const NO_ALLOWED_MARKETS_REASON = 'No Match Odds market'

export function normalizeIngestMarketName(name: string): string {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

export function isAllowedIngestMarketName(name: string): boolean {
  return ALLOWED_NORMALIZED.has(normalizeIngestMarketName(name))
}

/**
 * What a provider market (`GET /get-markets?event_id=`) is stored as, or null when it is skipped.
 *  - Match Odds: marketName "Match Odds" (normalized) with any provider type but 'bookmaker' -> 'match_odds' (unchanged).
 *  - Bookmaker: provider type 'bookmaker', a name containing "bookmaker" but not "toss", and at least two runners that
 *    each carry a selectionId and a name -> 'bookmaker'. Its prices come from the odds socket room of its market code
 *    and, at bet time, from the feed's bookmaker path (owner 2026-12-04: bookmaker markets must show).
 */
export type IngestMarketType = 'match_odds' | 'bookmaker'

/** A bookmaker market name: contains "bookmaker" and is not a toss market. */
export function isImportableBookmakerName(name: string): boolean {
  const normalized = normalizeIngestMarketName(name)
  return normalized.includes('bookmaker') && !normalized.includes('toss')
}

type ProviderMarketLike = { marketName?: unknown; type?: unknown; runners?: unknown }
type ProviderRunnerLike = { selectionId?: unknown; runnerName?: unknown }

const hasText = (value: unknown) => String(value ?? '').trim() !== ''

export function ingestMarketType(market: ProviderMarketLike | null | undefined): IngestMarketType | null {
  const name = String(market?.marketName ?? '')
  const providerType = String(market?.type ?? '').trim().toLowerCase()
  if (providerType === 'bookmaker') {
    if (!isImportableBookmakerName(name)) return null
    const runners = Array.isArray(market?.runners) ? (market.runners as ProviderRunnerLike[]) : []
    const complete = runners.length >= 2 && runners.every(runner => !!runner && hasText(runner.selectionId) && hasText(runner.runnerName))
    return complete ? 'bookmaker' : null
  }
  return isAllowedIngestMarketName(name) ? 'match_odds' : null
}

/** The upsert's name guard for the type being stored; a missing type means 'match_odds'. */
export function isAllowedIngestMarket(name: string, type?: string | null): boolean {
  const stored = String(type ?? 'match_odds').trim().toLowerCase()
  if (stored === 'match_odds') return isAllowedIngestMarketName(name)
  if (stored === 'bookmaker') return isImportableBookmakerName(name)
  return false
}

/** What every bookmaker market is called in admin and on the player sites (owner 2026-12-13). */
export const BOOKMAKER_MARKET_NAME = 'Bookmaker'

/**
 * The name a market is stored under. The provider calls its bookmaker market e.g. "Bookmaker 0 Commission"; it is
 * stored as "Bookmaker" (owner 2026-12-13: that name everywhere, admin and user). Other markets keep their name.
 * Migration 0030 renamed the bookmaker rows stored before this.
 */
export function storedMarketName(name: string, type?: string | null): string {
  return String(type ?? '').trim().toLowerCase() === 'bookmaker' ? BOOKMAKER_MARKET_NAME : name
}

/** True if provider returned at least one Match Odds market (normalized name matches allowlist). */
export function eventHasAnyAllowedProviderMarket(markets: unknown[] | null | undefined): boolean {
  for (const m of markets || []) {
    const raw = String((m as { marketName?: string })?.marketName ?? '')
    if (isAllowedIngestMarketName(raw)) return true
  }
  return false
}
