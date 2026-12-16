// A runner's book on a back/lay market priced in decimal odds (bookmaker): what the player wins or loses if that
// runner wins, from their open bets on the market, and the same after the stake in the bet slip (owner 2026-12-13:
// the player panel shows the bookmaker book, as Match Odds does in MatchOddsLayout).

export type BookBet = {
  marketId?: string | null
  market?: string | null
  marketName?: string | null
  selectionId?: string | number | null
  selection?: string | null
  type?: string | null
  side?: string | null
  odds?: number | string | null
  stake?: number | string | null
}

export type BookSlip = {
  marketId?: string | null
  market?: string | null
  selectionId?: string | number | null
  team?: string | null
  type?: string | null
  odds?: number | string | null
  stake?: number | string | null
}

type BookMarket = { id?: string | null; name?: string | null; marketCode?: string | null }
type BookRunner = { selection?: string | null; selectionId?: string | number | null }

const isSet = (value: unknown) => value != null && String(value) !== ''

/**
 * The bet or slip belongs to this market: by market id when it is the market's id or provider code, else by market
 * name. The event page names a market by its provider code while an open bet carries the market's DB id, so the two
 * ids never meet on a live page and the name decides (as MatchOddsLayout matches Match Odds).
 */
function onMarket(item: { marketId?: string | null; market?: string | null; marketName?: string | null }, market: BookMarket) {
  if (isSet(item.marketId)) {
    const id = String(item.marketId)
    if (id === String(market.id) || (isSet(market.marketCode) && id === String(market.marketCode))) return true
  }
  const name = item.market || item.marketName
  return !!name && name === market.name
}

/** The bet or slip is on this runner: by selection id when both have one, else by runner name. */
function onRunner(selectionId: string | number | null | undefined, selection: string | null | undefined, runner: BookRunner) {
  if (isSet(selectionId) && isSet(runner.selectionId)) return String(selectionId) === String(runner.selectionId)
  return !!selection && selection === runner.selection
}

/** One bet's P/L if `isThisRunner`'s runner wins; 0 for a bet with no stake or no price above 1. */
function legPnl(side: string, stakeValue: unknown, oddsValue: unknown, isThisRunner: boolean) {
  const stake = Number(stakeValue || 0)
  const odds = Number(oddsValue || 0)
  if (!(stake > 0) || !Number.isFinite(odds) || !(odds > 1)) return 0
  if (side === 'lay') return isThisRunner ? -stake * (odds - 1) : stake
  return isThisRunner ? stake * (odds - 1) : -stake
}

/** The open bets of this market. */
export function marketBookBets<T extends BookBet>(bets: readonly T[] | null | undefined, market: BookMarket): T[] {
  return (bets || []).filter(bet => onMarket(bet, market))
}

/** The player's P/L if this runner wins, from the bets of its market. */
export function runnerBook(marketBets: readonly BookBet[], runner: BookRunner): number {
  return marketBets.reduce((total, bet) => {
    const side = String(bet.type || bet.side || 'back').toLowerCase()
    return total + legPnl(side, bet.stake, bet.odds, onRunner(bet.selectionId, bet.selection, runner))
  }, 0)
}

/** The slip holds a stake on this market. */
export function slipOnMarket(slip: BookSlip | null | undefined, market: BookMarket): slip is BookSlip {
  return !!slip && Number(slip.stake || 0) > 0 && onMarket(slip, market)
}

/** The book after the slip's bet is placed (the book itself when the slip holds no stake on this market). */
export function runnerBookAfterSlip(current: number, slip: BookSlip | null | undefined, market: BookMarket, runner: BookRunner): number {
  if (!slipOnMarket(slip, market)) return current
  const side = String(slip.type || 'back').toLowerCase()
  return current + legPnl(side, slip.stake, slip.odds, onRunner(slip.selectionId, slip.team, runner))
}
