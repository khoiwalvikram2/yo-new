/**
 * The dashboard's GGR figures (owner 2026-12-14): the GGR card is cash + bonus-wallet bets, the NGR card the cash
 * part. Pure, so the agent dashboard's injected-deps test loads no database client.
 */

/** GGR on bonus-wallet bets, by product (bonusWalletGgrRepo). */
export interface BonusWalletGgr {
  casino: number
  matka: number
  total: number
  /** The settled casino bonus-wallet stakes, for the GGR Breakdown card's casino bets (the period read only). */
  casinoStake?: number
}

export const NO_BONUS_GGR: BonusWalletGgr = { casino: 0, matka: 0, total: 0 }

/**
 * From the product KPIs (casino: cash rounds only; matka: every matka bet) and the bonus-bet GGR: each product line
 * cash only, the bonus line, GGR = cash + bonus, and NGR = the cash part.
 */
export function splitDashboardGgr(parts: { sports: number; casino: number; matka: number }, bonus: BonusWalletGgr) {
  const sportsGGR = parts.sports || 0
  const casinoGGR = parts.casino || 0
  const matkaGGR = (parts.matka || 0) - bonus.matka
  const cashGGR = sportsGGR + casinoGGR + matkaGGR
  return { sportsGGR, casinoGGR, matkaGGR, bonusGGR: bonus.total, cashGGR, ggr: cashGGR + bonus.total, ngr: cashGGR }
}
