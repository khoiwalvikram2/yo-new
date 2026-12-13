/**
 * The feed gateway's id for a fancy market (sports_markets.provider_market_code, migration 0029).
 *
 * A fancy market is created here at bet time with a made-up market_code, f-<first 8 of event uuid>-<sanitized
 * line id>, which the gateway's GET /get-market-results cannot find (reason market_mapping_missing). The gateway keys
 * a fancy line by its catalogue marketId: the `id` of a /get-fancy-markets line and of the odds socket's
 * fancy-<eventCode> rows, which the player sites (user, user01, user02) send as the fancy leg's selectionId. Checked
 * live on 2026-12-13: market_ids=<line id> resolves the line, its exMarketId hash and our market_code do not.
 *
 * The selection id comes from the client, so it is recorded only when the live line used to price the bet was
 * matched by that id (fetchFancyOdds also matches by name), and only on the market row whose market_code was built
 * from it. Otherwise a bet could be priced on one line and settled from another.
 */
import { and, eq, isNull } from 'drizzle-orm'
import { sportsMarketsTable } from '@shared/db/schema.js'
import type { db as DbClient } from '../../../db/client.js'

export const FANCY_PROVIDER_CODE_MAX = 64
const FANCY_PROVIDER_CODE = /^[A-Za-z0-9._:-]+$/

/** A provider fancy id as stored: a string of at most 64 of A-Z a-z 0-9 . _ : - ; anything else is null. */
export function normalizeFancyProviderCode(raw: unknown): string | null {
  let value: string
  if (typeof raw === 'string') value = raw.trim()
  else if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) value = String(raw)
  else return null
  if (!value || value.length > FANCY_PROVIDER_CODE_MAX || !FANCY_PROVIDER_CODE.test(value)) return null
  return value
}

/**
 * The market_code a fancy market gets from its line id (or, without one, the leg's marketCode). The format of
 * every fancy row already in sports_markets: do not change it. '' when nothing is left after sanitizing.
 */
export function fancyMarketCodeFor(rawSource: string, eventId: string): string {
  const sanitized = rawSource
    .replace(/[^a-zA-Z0-9\s-]/g, '') // Remove special chars except spaces and hyphens
    .replace(/\s+/g, '-') // Replace ALL spaces with hyphens
    .replace(/^-+|-+$/g, '') // Remove leading/trailing hyphens
    .replace(/-+/g, '-') // Collapse multiple hyphens
    .toLowerCase()
    .substring(0, 50) // Limit to 50 chars to leave room for event prefix
  if (!sanitized) return ''
  // First 8 chars of the event uuid keep market_code globally unique (its unique index spans all events).
  return `f-${eventId.substring(0, 8)}-${sanitized}`.substring(0, 64)
}

/**
 * The provider id to record for a placed fancy leg, or null: the leg's selection id, when it is a plain id, the
 * live line that priced the bet has exactly that id, and the market row is the one keyed by it.
 */
export function pickFancyProviderMarketCode(input: {
  selectionId: unknown
  liveLineId: unknown
  marketCode: string | null | undefined
  eventId: string
}): string | null {
  const code = normalizeFancyProviderCode(input.selectionId)
  if (!code) return null
  if (normalizeFancyProviderCode(input.liveLineId) !== code) return null
  if (!input.marketCode || input.marketCode !== fancyMarketCodeFor(code, input.eventId)) return null
  return code
}

export type FancyProviderCodeOutcome = 'recorded' | 'unchanged' | 'conflict' | 'missing'

/**
 * Fills sports_markets.provider_market_code for a fancy market that has none. A different value already there is
 * never overwritten: it is logged and left alone (the market is then settled by hand).
 */
export async function recordFancyProviderMarketCode(
  executor: typeof DbClient,
  marketId: string,
  code: string,
): Promise<FancyProviderCodeOutcome> {
  const filled = await executor
    .update(sportsMarketsTable)
    .set({ providerMarketCode: code })
    .where(and(
      eq(sportsMarketsTable.id, marketId),
      eq(sportsMarketsTable.type, 'fancy'),
      isNull(sportsMarketsTable.providerMarketCode),
    ))
    .returning({ id: sportsMarketsTable.id })
  if (filled.length) return 'recorded'
  const [current] = await executor
    .select({ providerMarketCode: sportsMarketsTable.providerMarketCode })
    .from(sportsMarketsTable)
    .where(and(eq(sportsMarketsTable.id, marketId), eq(sportsMarketsTable.type, 'fancy')))
    .limit(1)
  if (!current) return 'missing'
  if (current.providerMarketCode === code) return 'unchanged'
  console.warn('[sports] fancy market keeps its provider_market_code; a bet named another line id', {
    marketId, stored: current.providerMarketCode, offered: code,
  })
  return 'conflict'
}
