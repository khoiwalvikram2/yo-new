/**
 * Where bet placement reads a market's live quote.
 *
 * Match Odds come from the market-odds path (`?market_ids=<code>`). Bookmaker markets come from the bookmaker path
 * (`?event_id=<provider event id>&market_ids=<code>`): the market-odds path answers a bookmaker code with a
 * placeholder SUSPENDED market, so a bookmaker bet could never pass there (owner 2026-12-04: bookmaker must work).
 * Both answer `{ data: [market] }` in the same exchange shape, so the caller parses them alike.
 */
export type MarketOddsPaths = { marketOddsPath: string; bookmakerOddsPath: string }

export type MarketOddsRequest = { path: string; query: Record<string, string> }

export function marketOddsRequest(
  params: { marketType?: 'exchange' | 'bookmaker' | 'fancy'; marketCode?: string | null; eventCode?: string | null },
  paths: MarketOddsPaths,
): MarketOddsRequest | null {
  const marketCode = String(params.marketCode ?? '').trim()
  if (!marketCode) return null
  if (params.marketType === 'bookmaker') {
    const eventCode = String(params.eventCode ?? '').trim()
    if (!paths.bookmakerOddsPath || !eventCode) return null
    return { path: paths.bookmakerOddsPath, query: { event_id: eventCode, market_ids: marketCode } }
  }
  if (!paths.marketOddsPath) return null
  return { path: paths.marketOddsPath, query: { market_ids: marketCode } }
}
