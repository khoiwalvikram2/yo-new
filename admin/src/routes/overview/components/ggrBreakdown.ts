import type { DrillRequest } from './drilldownContext'

/* The NGR Breakdown card (owner 2026-12-19, the client's sheet): the period's settled bets and what was paid back on
   them, product by product, then the GGR on bonus-type bets, down to NGR, from the period KPIs. Casino bets are the
   cash rounds plus every bonus wallet (casinoBonusTurnover), matka bets every wallet already, sports bets cash at the
   liability. A product's wins are its bets less its GGR (cash + bonus wallet), so bets less wins is the GGR card,
   and less the bonus-type bets (bonusGGR) it is the NGR card. */

export interface GgrBreakdownKpis {
  ggr?: number
  ngr?: number
  bonusGGR?: number
  sportsTurnover?: number
  casinoTurnover?: number
  matkaTurnover?: number
  sportsGGR?: number
  casinoGGR?: number
  matkaGGR?: number
  casinoBonusTurnover?: number
  casinoBonusGGR?: number
  matkaBonusGGR?: number
}

export type BreakdownProduct = 'casino' | 'sports' | 'matka'

export interface GgrBreakdownLine {
  label: string
  value: number
  /** bets and the NGR total add; wins and the bonus-type bets are deductions. */
  kind: 'bets' | 'wins' | 'bonus' | 'total'
  product?: BreakdownProduct
  /** The rows behind the line; none for a switched-off product, whose lists are refused. */
  drill?: DrillRequest
}

const n = (value?: number) => (Number.isFinite(value) ? (value as number) : 0)

/** The card's lines: every product's bets, every product's wins, the bonus-type bets, then NGR. */
export function ggrBreakdownLines(k: GgrBreakdownKpis, productsOn: readonly string[], bonusesOn: boolean): GgrBreakdownLine[] {
  const products: Array<{ product: BreakdownProduct; bets: string; wins: string; staked: number; ggr: number }> = [
    { product: 'casino', bets: 'Total Casino Bets (Cash + All Bonus Type)', wins: 'Total Casino Wins', staked: n(k.casinoTurnover) + n(k.casinoBonusTurnover), ggr: n(k.casinoGGR) + n(k.casinoBonusGGR) },
    { product: 'sports', bets: 'Total Sports Bets', wins: 'Total Sports Wins', staked: n(k.sportsTurnover), ggr: n(k.sportsGGR) },
    { product: 'matka', bets: 'Total Matka Bets (Cash + Bonus)', wins: 'Total Matka Wins', staked: n(k.matkaTurnover), ggr: n(k.matkaGGR) + n(k.matkaBonusGGR) },
  ]
  // A switched-off product keeps its lines while its bets still count in GGR, so the card still adds up.
  const shown = products.filter((p) => productsOn.includes(p.product) || p.staked !== 0 || p.ggr !== 0)
  const drill = (kind: string, p: (typeof products)[number]) => (productsOn.includes(p.product) ? { drill: { kind, arg: p.product } } : {})
  const bonus = n(k.bonusGGR)
  return [
    ...shown.map((p): GgrBreakdownLine => ({ label: p.bets, value: p.staked, kind: 'bets', product: p.product, ...drill('ggr_bets', p) })),
    ...shown.map((p): GgrBreakdownLine => ({ label: p.wins, value: p.staked - p.ggr, kind: 'wins', product: p.product, ...drill('ggr_wins', p) })),
    // As in Money Flow: shown with the bonuses module on, and with it off while bets made before still count.
    ...(bonusesOn || bonus !== 0 ? [{ label: 'All Bonus Type Bets', value: bonus, kind: 'bonus' as const, drill: { kind: 'bonus_ggr' } }] : []),
    { label: 'Net Gaming Revenue (NGR)', value: n(k.ngr), kind: 'total', drill: { kind: 'net_ggr', title: 'NGR' } },
  ]
}
