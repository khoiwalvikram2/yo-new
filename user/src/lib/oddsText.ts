/**
 * Odds as players read them. A bookmaker price shows as its rate, as on the gw sites (owner 2026-12-16):
 * (decimal price − 1) × 100, so 2.92 → "192", 1.48 → "48", 1.335 → "33.5". A whole rate has no point; otherwise
 * only the decimals it needs (at most 2). Fancy runs are whole numbers; every other price keeps 2 decimals.
 * Display only: bets are still sent, stored and settled at the decimal price.
 */
export function isBookmakerMarketType(type: unknown): boolean {
  return String(type ?? '').trim().toLowerCase() === 'bookmaker'
}

export function formatBookmakerRate(price: unknown): string {
  const value = Number(price)
  if (price == null || price === '' || !Number.isFinite(value) || value <= 1) return '-'
  return String(Math.round((value - 1) * 10000) / 100)
}

export function formatOdds(price: number, marketType?: unknown): string {
  const type = String(marketType ?? '').trim().toLowerCase()
  if (type === 'bookmaker') return formatBookmakerRate(price)
  return type === 'fancy' ? price.toFixed(0) : price.toFixed(2)
}

/** Fancy runs and bookmaker rates come from the feed: a slip shows them but the player cannot edit them. */
export function isFixedOddsMarket(marketType: unknown): boolean {
  const type = String(marketType ?? '').trim().toLowerCase()
  return type === 'fancy' || type === 'bookmaker'
}
