/**
 * GGR on bonus-wallet bets (owner 2026-12-14): the dashboard's GGR card is cash + bonus, its NGR card the cash part.
 *
 * A bonus bet is a casino round played from the bonus or referral-bonus wallet (casino_bets.wallet_type other than
 * 'cash') or a matka bet from the bonus wallet (matka_bets.wallet_type other than 'cash'); sports bets are cash only.
 * Its GGR is the house's on a settled bet, as the cash figures count it: a casino round's stake less its payout
 * (won / lost), a matka bet's stake less its win (won) or its stake (lost). Bets are taken by created_at in the
 * range the KPI repos use (coerceReportingRangeStart/End in the whitelabel's time zone), in the given currency.
 *
 * The cash figures differ by product: casino KPIs and snapshots count cash rounds only, while matka KPIs and
 * snapshots count every matka bet. splitDashboardGgr (services/dashboardGgrSplit) takes the matka bonus part back
 * out of the matka figure.
 */
import { db } from '@/db/client.js'
import { casinoBets, matkaBets } from '@shared/db/schema.js'
import { and, eq, gte, inArray, lte, ne, sql, type SQL } from 'drizzle-orm'
import { getWhitelabelTimezone } from '@src/shared/whitelabelConfig.js'
import { coerceReportingRangeEnd, coerceReportingRangeStart } from '@src/shared/dateUtils.js'
import { sqlDateBucketText } from '@src/shared/reportingSql.js'
import { inAgentPlayers } from './agentPlayerScope.js'
import { NO_BONUS_GGR, type BonusWalletGgr } from '@src/services/dashboardGgrSplit.js'

export { NO_BONUS_GGR, splitDashboardGgr, type BonusWalletGgr } from '@src/services/dashboardGgrSplit.js'

export interface BonusWalletGgrFilter {
  tenant: string
  whitelabelId?: string
  currency?: string
  dateFrom?: Date | string
  dateTo?: Date | string
  /** An agent's dashboard: only the agent's players (subtree and referral, agentPlayerScope). */
  agentId?: string
}

const DEFAULT_TZ = 'Asia/Kolkata'

async function timezoneOf(tenant: string): Promise<string> {
  try {
    const tz = await getWhitelabelTimezone(tenant)
    return tz && tz.trim() ? tz.trim() : DEFAULT_TZ
  } catch {
    return DEFAULT_TZ
  }
}

const casinoHouse = sql<number>`COALESCE(SUM(${casinoBets.stake}::numeric - COALESCE(${casinoBets.payout}, ${casinoBets.winAmount}, 0)::numeric), 0)`
/** The same rounds' stakes: the GGR Breakdown card's casino bets are the cash stakes plus these. */
const casinoStake = sql<number>`COALESCE(SUM(${casinoBets.stake}::numeric), 0)`
const matkaHouse = sql<number>`COALESCE(SUM(${matkaBets.betAmount}::numeric - CASE WHEN ${matkaBets.status} = 'won' THEN COALESCE(${matkaBets.actualWin}::numeric, 0) ELSE 0 END), 0)`

function conditions(filter: BonusWalletGgrFilter, tz: string) {
  const from = filter.dateFrom ? coerceReportingRangeStart(filter.dateFrom as any, tz) : null
  const to = filter.dateTo ? coerceReportingRangeEnd(filter.dateTo as any, tz) : null
  const casino: SQL[] = [eq(casinoBets.tenant, filter.tenant), ne(casinoBets.walletType, 'cash'), inArray(casinoBets.status, ['won', 'lost'])]
  const matka: SQL[] = [eq(matkaBets.tenant, filter.tenant), ne(matkaBets.walletType, 'cash'), inArray(matkaBets.status, ['won', 'lost'])]
  if (filter.whitelabelId) {
    casino.push(eq(casinoBets.whitelabelId, filter.whitelabelId))
    matka.push(eq(matkaBets.whitelabelId, filter.whitelabelId))
  }
  if (filter.currency) {
    casino.push(eq(casinoBets.currency, filter.currency))
    matka.push(eq(matkaBets.currency, filter.currency))
  }
  if (filter.agentId) {
    casino.push(inAgentPlayers(casinoBets.userId, filter.agentId, filter.tenant))
    matka.push(inAgentPlayers(matkaBets.userId, filter.agentId, filter.tenant))
  }
  if (from) {
    casino.push(gte(casinoBets.createdAt, from))
    matka.push(gte(matkaBets.createdAt, from))
  }
  if (to) {
    casino.push(lte(casinoBets.createdAt, to))
    matka.push(lte(matkaBets.createdAt, to))
  }
  return { casino: and(...casino), matka: and(...matka) }
}

const money = (value: unknown) => Number(value ?? 0) || 0

/** The period's bonus-bet GGR, by product, and the settled casino bonus-wallet stakes. */
export async function getBonusWalletGgrDb(filter: BonusWalletGgrFilter): Promise<BonusWalletGgr> {
  const where = conditions(filter, await timezoneOf(filter.tenant))
  const [[casino], [matka]] = await Promise.all([
    db.select({ ggr: casinoHouse, stake: casinoStake }).from(casinoBets).where(where.casino),
    db.select({ ggr: matkaHouse }).from(matkaBets).where(where.matka),
  ])
  const c = money(casino?.ggr)
  const m = money(matka?.ggr)
  return { casino: c, matka: m, total: c + m, casinoStake: money(casino?.stake) }
}

/** The bonus-bet GGR of each day (YYYY-MM-DD in the whitelabel's time zone), for the dashboard's trend points. */
export async function getBonusWalletGgrByDayDb(filter: BonusWalletGgrFilter): Promise<Map<string, BonusWalletGgr>> {
  const tz = await timezoneOf(filter.tenant)
  const where = conditions(filter, tz)
  const casinoDay = sqlDateBucketText(casinoBets.createdAt, tz)
  const matkaDay = sqlDateBucketText(matkaBets.createdAt, tz)
  const [casino, matka] = await Promise.all([
    db.select({ day: casinoDay, ggr: casinoHouse }).from(casinoBets).where(where.casino).groupBy(casinoDay),
    db.select({ day: matkaDay, ggr: matkaHouse }).from(matkaBets).where(where.matka).groupBy(matkaDay),
  ])
  const days = new Map<string, BonusWalletGgr>()
  const at = (day: string) => days.get(day) ?? { ...NO_BONUS_GGR }
  for (const row of casino) {
    const point = at(String(row.day))
    point.casino += money(row.ggr)
    point.total += money(row.ggr)
    days.set(String(row.day), point)
  }
  for (const row of matka) {
    const point = at(String(row.day))
    point.matka += money(row.ggr)
    point.total += money(row.ggr)
    days.set(String(row.day), point)
  }
  return days
}
