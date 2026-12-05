import type { BonusStatDef } from './bonusAwardsModel'

/** A raw server word in sentence case, for display only: 'DEPOSIT_MATCH' → 'Deposit match'. */
export function sentenceCase(raw: string | null | undefined): string {
  const words = (raw ?? '').trim().replace(/[_-]+/g, ' ').toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ''
}

/** The toolbar's second line: the nav group, the count once known, and the zone the times are in. */
export function bonusCardsLine(group: string | null | undefined, total: number | undefined): string {
  const count = total == null ? undefined : `${total.toLocaleString()} bonus card${total === 1 ? '' : 's'}`
  return [group, count, 'Times in IST'].filter(Boolean).join(' · ')
}

/* The four card figures the strip shows, in order, with notes short enough for one line. */
const STRIP_ORDER = ['total', 'totalBonusPaid', 'bonusWallet', 'wageringRemaining'] as const
const STRIP_NOTES: Partial<Record<string, string>> = {
  totalBonusPaid: 'Active and completed cards',
  bonusWallet: 'Bonus wallet balances',
  wageringRemaining: 'Active cards only',
}

/** Splits the card figures: four for the strip, every other one for Insights in its own order. */
export function splitCardStats(stats: readonly BonusStatDef[]): { strip: BonusStatDef[]; insights: BonusStatDef[] } {
  const byKey = new Map(stats.map((stat) => [stat.key, stat]))
  const strip = STRIP_ORDER.flatMap((key) => {
    const stat = byKey.get(key)
    return stat ? [{ ...stat, note: STRIP_NOTES[key] }] : []
  })
  const insights = stats.filter((stat) => !(STRIP_ORDER as readonly string[]).includes(stat.key))
  return { strip, insights }
}
