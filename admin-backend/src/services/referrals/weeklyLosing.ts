import { DateTime } from 'luxon'

/**
 * Weekly Losing referral rewards (owner 2026-12-14). The direct referrer (tier 1 only) earns a percentage of what the
 * player they referred lost in a week, Monday 00:00 to Monday 00:00 IST:
 *
 *   - Casino Losing: the casino loss alone;
 *   - Sports Losing: the sports loss alone;
 *   - Total Losing: casino and sports netted together, so a win in one takes off a loss in the other.
 *
 * A week the player won pays nothing, and nothing carries into the next week. Matka is not counted. Total Losing is
 * never on together with Casino or Sports Losing: the same loss would be paid twice (losingModesConflict). The rules
 * pay through the referral settlement like every other referral earning (Cash, Bonus or Split, as the rule says).
 *
 * Pure logic only; the job is weeklyLosingService.ts.
 */

export const LOSING_RULE_TYPES = ['CASINO_LOSING', 'SPORTS_LOSING', 'TOTAL_LOSING'] as const
export type LosingRuleType = (typeof LOSING_RULE_TYPES)[number]
export type LosingDomain = 'casino' | 'sports'

export const LOSING_MODES_CONFLICT_MESSAGE =
  'Total Losing cannot be on together with Casino Losing or Sports Losing: the same loss would be paid twice.'

const IST = 'Asia/Kolkata'

export function isLosingRuleType(value: string): value is LosingRuleType {
  return (LOSING_RULE_TYPES as readonly string[]).includes(value)
}

/** Whether the enabled modes hold Total Losing together with Casino or Sports Losing. */
export function losingModesConflict(modes: readonly string[]): boolean {
  return modes.includes('TOTAL_LOSING') && (modes.includes('CASINO_LOSING') || modes.includes('SPORTS_LOSING'))
}

/** The products a losing rule reads. */
export function losingDomains(ruleType: LosingRuleType): readonly LosingDomain[] {
  if (ruleType === 'CASINO_LOSING') return ['casino']
  if (ruleType === 'SPORTS_LOSING') return ['sports']
  return ['casino', 'sports']
}

export interface LosingRuleLike {
  ruleType: string
  isActive: boolean | null
}

/**
 * The losing rules that pay: active, with their mode on in the program. Should Total Losing and a separate one both be
 * on (the program form and the server refuse it, but an older row could hold it), only Total pays.
 */
export function losingRulesInForce<R extends LosingRuleLike>(rules: readonly R[], enabledModes: readonly string[]): R[] {
  const inForce = rules.filter((rule) => rule.isActive === true && isLosingRuleType(rule.ruleType) && enabledModes.includes(rule.ruleType))
  const total = inForce.filter((rule) => rule.ruleType === 'TOTAL_LOSING')
  return total.length > 0 ? total : inForce
}

/** A player's settled P/L for the week, per product, as the player sees it: negative = the player lost. */
export interface WeekPl {
  casino: number
  sports: number
}

/** The loss a rule pays on for the week; 0 when the player did not lose there. */
export function weeklyLossBase(ruleType: LosingRuleType, pl: WeekPl): number {
  const net = losingDomains(ruleType).reduce((sum, domain) => sum + (Number(pl[domain]) || 0), 0)
  return net < 0 ? round2(-net) : 0
}

function firstTier(map: unknown): number | null {
  if (!map || typeof map !== 'object') return null
  const raw = (map as Record<string, unknown>)['1'] ?? (map as Record<string, unknown>).tier1
  if (raw === undefined || raw === null || raw === '') return null
  const value = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(value) ? value : null
}

/** The rule's percentage: fixedAmounts[1], where the admin form saves it, else tierRates[1]; held to 0-100. */
export function rulePercent(rule: { fixedAmounts?: unknown; tierRates?: unknown }): number {
  const value = firstTier(rule.fixedAmounts) ?? firstTier(rule.tierRates) ?? 0
  return Math.min(100, Math.max(0, value))
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/** The referrer's reward: the percentage of the loss, rounded to paise. */
export function losingReward(lossBase: number, percent: number): number {
  if (!(lossBase > 0) || !(percent > 0)) return 0
  return round2((lossBase * percent) / 100)
}

export interface IstWeek {
  from: Date
  to: Date
}

/** The last `count` completed weeks, Monday 00:00 to Monday 00:00 IST, newest first. */
export function completedIstWeeks(now: Date, count: number): IstWeek[] {
  const thisMonday = DateTime.fromJSDate(now, { zone: IST }).startOf('week')
  return Array.from({ length: count }, (_, index) => {
    const from = thisMonday.minus({ weeks: index + 1 })
    return { from: from.toJSDate(), to: from.plus({ weeks: 1 }).toJSDate() }
  })
}

/** A rule pays a week only if it was made before that week ended: switching one on never pays older weeks back. */
export function ruleCoversWeek(ruleCreatedAt: Date | string, week: IstWeek): boolean {
  const created = ruleCreatedAt instanceof Date ? ruleCreatedAt : new Date(ruleCreatedAt)
  return created.getTime() < week.to.getTime()
}

/**
 * What to do with a referee's week for one rule: pay it, wait for the week's open bets in the rule's products to
 * settle, or nothing (no loss). The oldest week the job looks at (lastChance) pays on what has settled by then, so a
 * bet left open for long never holds the week back for good.
 */
export function weekDecision(input: { lossBase: number; openInRuleDomains: boolean; lastChance: boolean }): 'pay' | 'defer' | 'none' {
  if (!(input.lossBase > 0)) return 'none'
  if (input.openInRuleDomains && !input.lastChance) return 'defer'
  return 'pay'
}
