/** Decimal odds as the exchange shows them: two decimals; '-' for a missing price. */
export function formatDecimalOdds(price: unknown): string {
  const value = Number(price)
  if (price == null || price === '' || !Number.isFinite(value)) return '-'
  return value.toFixed(2)
}

/** True for a bookmaker market type (sports_markets.type, or an event market's kind). */
export function isBookmakerMarketType(type: unknown): boolean {
  return String(type ?? '').trim().toLowerCase() === 'bookmaker'
}

/**
 * Bookmaker rate as the player sites show it (owner 2026-12-16, as gw does): (decimal price - 1) x 100, so
 * 2.92 -> "192", 1.48 -> "48", 1.335 -> "33.5". Whole when it can be, otherwise only the decimals it needs (at
 * most 2). Display only: bets are still placed, stored and settled at the decimal price.
 */
export function formatBookmakerRate(price: unknown): string {
  const value = Number(price)
  if (price == null || price === '' || !Number.isFinite(value) || value <= 1) return '-'
  return String(Math.round((value - 1) * 10000) / 100)
}

/** Odds text for a price in a market: a bookmaker rate, otherwise decimal odds. */
export function formatOddsForMarket(price: unknown, marketType: unknown): string {
  return isBookmakerMarketType(marketType) ? formatBookmakerRate(price) : formatDecimalOdds(price)
}
