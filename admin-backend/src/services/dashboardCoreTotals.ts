/**
 * How the dashboard adds whitelabels in "All whitelabels" (director core mode): like with like, and never a silent 0.
 *
 * Each whitelabel is read on its own, in its own base currency. Before anything is added its money is taken into
 * the platform's currency at the rates the Currency Management page keeps (currencyService), with the admin
 * client's own formula: amount / from.exchangeRate * to.exchangeRate (CurrencyContext.convertAmount). Counts are
 * never converted.
 *
 * The platform's currency is the base currency of the platform row (app_configs 'default', else INR). It is the
 * currency the admin client assumes core-mode figures are in: in core mode the request context's whitelabel is
 * 'default', so appDisplayConfig answers that row's base currency and convertFromWhitelabelCurrency converts from
 * it. Before, the amounts were added raw, so rupees and dollars were added as one currency.
 *
 * A whitelabel whose currency cannot be read, whose currency (or the platform's) has no usable rate, or one of
 * whose reads fails is left out of every figure and named in `leftOut`; it used to be read as INR or counted as 0.
 * When no whitelabel can be read at all the answer fails: there is nothing true to show.
 */
import { currencyService } from '@/services/currencyService.js'
import { currencyManagementService } from '@/services/currencyManagementService.js'
import type { CurrencyCode } from '@/types/currency.js'
import type { DashboardKPIs } from '@/services/dashboardService.js'

/** The platform row: core mode's request context, and where its currency is configured. */
export const PLATFORM_TENANT = 'default'

export interface CoreWhitelabel {
  id: string
  /** What the left-out list says. */
  name: string
}

/** The reads core mode needs besides each whitelabel's own figures; the unit tests stand in for them. */
export interface CoreDeps {
  whitelabels: () => Promise<CoreWhitelabel[]>
  /** A tenant's base currency; for PLATFORM_TENANT, the currency core-mode money is reported in. */
  currency: (tenant: string) => Promise<string>
  /** A currency's rate against USD, or undefined when it has none. */
  rate: (code: string) => Promise<number | undefined>
}

export interface CoreRead<T> {
  /** Each whitelabel that read fine, with the factor that takes its money into the platform's currency. */
  parts: Array<{ whitelabel: CoreWhitelabel; value: T; factor: number }>
  /** The names of the whitelabels left out, in list order. */
  leftOut: string[]
}

/** The rate the Currency Management page keeps for `code`, read as the currencies query reads it. */
export async function exchangeRate(code: string): Promise<number | undefined> {
  await currencyManagementService.ready()
  return currencyService.getCurrency(code as CurrencyCode)?.exchangeRate
}

const usable = (rate: number | undefined): rate is number => typeof rate === 'number' && Number.isFinite(rate) && rate > 0

/**
 * Reads every whitelabel with `read` (its id and its own currency) and gives each answer with its factor.
 * A whitelabel already in the platform's currency needs no rate.
 */
export async function readEveryWhitelabel<T>(
  deps: CoreDeps,
  read: (tenant: string, currency: string) => Promise<T>,
): Promise<CoreRead<T>> {
  const list = await deps.whitelabels()
  if (list.length === 0) return { parts: [], leftOut: [] }
  const target = await deps.currency(PLATFORM_TENANT)
  const outcomes = await Promise.all(list.map(async (whitelabel) => {
    try {
      const currency = await deps.currency(whitelabel.id)
      let factor = 1
      if (currency !== target) {
        const [from, to] = await Promise.all([deps.rate(currency), deps.rate(target)])
        if (!usable(from) || !usable(to)) return { whitelabel }
        factor = to / from
      }
      return { whitelabel, value: await read(whitelabel.id, currency), factor }
    } catch {
      return { whitelabel }
    }
  }))
  const parts: CoreRead<T>['parts'] = []
  const leftOut: string[] = []
  for (const outcome of outcomes) {
    if ('value' in outcome) parts.push(outcome as CoreRead<T>['parts'][number])
    else leftOut.push(outcome.whitelabel.name)
  }
  if (parts.length === 0) throw new Error(`No whitelabel's figures could be read: ${leftOut.join(', ')}`)
  return { parts, leftOut }
}

/** `value` with the money fields `keys` multiplied by `factor`; every other field as it is. */
export function scaled<T extends object>(value: T, factor: number, keys: ReadonlyArray<keyof T>): T {
  const copy = { ...value }
  for (const key of keys) (copy[key] as number) = Number(value[key] || 0) * factor
  return copy
}

/** The KPI figures that are money, converted; every other number is a count, a rate or a derived figure. */
const KPI_MONEY = [
  'turnover', 'sportsTurnover', 'casinoTurnover', 'matkaTurnover', 'ggr', 'ngr', 'liquidity', 'exposure',
  'totalDeposits', 'totalWithdrawals', 'netDeposits', 'sportsGGR', 'casinoGGR', 'matkaGGR', 'agentCommission',
  'bonusPayouts', 'totalSettlement', 'liveSettlement', 'liveCommission', 'totalCommission', 'ftd',
] as const satisfies ReadonlyArray<keyof DashboardKPIs>
const KPI_COUNTS = [
  'unmatchedOrders', 'upcomingDrawCutoffs', 'activePlayers', 'newPlayers', 'totalPlayers', 'totalBets', 'sportsBets',
  'casinoBets', 'matkaBets', 'ftdCount', 'totalSessions',
] as const satisfies ReadonlyArray<keyof DashboardKPIs>

/** Every figure 0 and every list empty: the platform with no whitelabel. */
export function emptyKPIs(): DashboardKPIs {
  const zero = Object.fromEntries([...KPI_MONEY, ...KPI_COUNTS].map((key) => [key, 0]))
  return {
    ...(zero as Record<(typeof KPI_MONEY)[number] | (typeof KPI_COUNTS)[number], number>),
    jackpotStatus: 'Stable', alerts: [], approvalsPending: [], auditSpotlight: [],
    ltv: 0, arpu: 0, arppu: 0, conversionRate: 0, retentionRate: 0, churnRate: 0, dauMauRatio: 0,
    avgSessionDuration: 0, avgBetSize: 0, winRate: 0, riskScore: 0, complianceScore: 0,
    revenueGrowth: 0, playerGrowth: 0, depositGrowth: 0, avgSessionsPerUser: 0, bounceRate: 0,
  }
}

/**
 * The platform's KPIs: each whitelabel's money converted and added, counts added, lists joined, and the averages
 * and rates worked out again from the totals. Session, risk, compliance and growth figures stay 0 in core mode.
 */
export function sumCoreKPIs(read: CoreRead<DashboardKPIs>): DashboardKPIs {
  const total = emptyKPIs()
  for (const { value, factor } of read.parts) {
    for (const key of KPI_MONEY) total[key] += (value[key] || 0) * factor
    for (const key of KPI_COUNTS) total[key] += value[key] || 0
    total.alerts.push(...(value.alerts || []))
    total.approvalsPending.push(...(value.approvalsPending || []))
    total.auditSpotlight.push(...(value.auditSpotlight || []))
  }
  total.ngr = total.ggr - total.agentCommission - total.bonusPayouts
  total.ltv = total.totalPlayers > 0 ? total.ggr / total.totalPlayers : 0
  total.arpu = total.activePlayers > 0 ? total.ggr / total.activePlayers : 0
  total.arppu = total.ftdCount > 0 ? total.ggr / total.ftdCount : 0
  total.conversionRate = total.totalPlayers > 0 ? (total.ftdCount / total.totalPlayers) * 100 : 0
  total.retentionRate = total.totalPlayers > 0 ? (total.activePlayers / total.totalPlayers) * 100 : 0
  total.churnRate = total.totalPlayers > 0 ? 100 - total.retentionRate : 0
  total.dauMauRatio = total.totalPlayers > 0 ? (total.activePlayers / total.totalPlayers) * 100 : 0
  total.avgBetSize = total.totalBets > 0 ? total.turnover / total.totalBets : 0
  total.winRate = total.turnover > 0 ? ((total.turnover - total.ggr) / total.turnover) * 100 : 0
  total.avgSessionsPerUser = total.activePlayers > 0 ? total.totalSessions / total.activePlayers : 0
  return { ...total, leftOut: read.leftOut }
}
