import { db } from '@src/db/client.js'
import { referralPrograms, referralAttributions, referralEarnings, sportsBets, casinoBets } from '@shared/db/schema.js'
import { and, eq, gt, gte, lt, inArray, sql } from 'drizzle-orm'
import type { WeekPl } from '@src/services/referrals/weeklyLosing.js'

/**
 * Reads and writes of the Weekly Losing referral job (weeklyLosingService.ts). A referee's week is read the way the
 * marketing Losing Bonus reads a player's loss (losingBonusRepo.ts): bets PLACED in the week, settled ones only,
 * sports P/L from `pl`, casino P/L as payout less stake. Casino counts cash-wallet bets only, as commission does
 * (LiveGGRReader): a referrer is never paid real money on a referee's bonus play. Matka is not read.
 */

/** Every referral program, or the one tenant's. */
export async function listReferralProgramsForLosingDb(tenant?: string) {
  return db
    .select({ id: referralPrograms.id, tenant: referralPrograms.tenant, enabledModes: referralPrograms.enabledModes })
    .from(referralPrograms)
    .where(tenant ? eq(referralPrograms.tenant, tenant) : undefined)
}

/**
 * The tenant's confirmed referrals made by a player (referrerId > 0, as getConfirmedReferrerOfDb reads them): a player
 * who signed up on an agent's link is the agent's, paid by commission, and earns its referrer nothing here.
 */
export async function listConfirmedPlayerReferralsDb(
  tenant: string
): Promise<Array<{ attributionId: number; refereeId: number; referrerId: number }>> {
  return db
    .select({
      attributionId: referralAttributions.id,
      refereeId: referralAttributions.refereeId,
      referrerId: referralAttributions.referrerId,
    })
    .from(referralAttributions)
    .where(
      and(
        eq(referralAttributions.tenant, tenant),
        eq(referralAttributions.status, 'confirmed'),
        gt(referralAttributions.referrerId, 0)
      )
    )
}

/** Each referee's settled P/L for bets placed in [from, to), per product (player side: negative = lost). */
export async function refereeWeekPlDb(
  tenant: string,
  refereeIds: readonly number[],
  from: Date,
  to: Date
): Promise<Map<number, WeekPl>> {
  const result = new Map<number, WeekPl>()
  if (refereeIds.length === 0) return result
  const ids = [...refereeIds]
  const [sportsRows, casinoRows] = await Promise.all([
    db
      .select({ userId: sportsBets.userId, pl: sql<string>`COALESCE(SUM(${sportsBets.pl}::numeric), 0)` })
      .from(sportsBets)
      .where(
        and(
          eq(sportsBets.tenant, tenant),
          inArray(sportsBets.userId, ids),
          inArray(sportsBets.status, ['won', 'lost', 'settled']),
          gte(sportsBets.createdAt, from),
          lt(sportsBets.createdAt, to)
        )
      )
      .groupBy(sportsBets.userId),
    db
      .select({
        userId: casinoBets.userId,
        pl: sql<string>`COALESCE(SUM(COALESCE(${casinoBets.payout}::numeric, ${casinoBets.winAmount}::numeric, 0) - ${casinoBets.stake}::numeric), 0)`,
      })
      .from(casinoBets)
      .where(
        and(
          eq(casinoBets.tenant, tenant),
          inArray(casinoBets.userId, ids),
          eq(casinoBets.walletType, 'cash'),
          inArray(casinoBets.status, ['won', 'lost']),
          gte(casinoBets.createdAt, from),
          lt(casinoBets.createdAt, to)
        )
      )
      .groupBy(casinoBets.userId),
  ])
  const row = (userId: number) => {
    const existing = result.get(userId)
    if (existing) return existing
    const fresh = { casino: 0, sports: 0 }
    result.set(userId, fresh)
    return fresh
  }
  for (const r of sportsRows) row(Number(r.userId)).sports = Number(r.pl) || 0
  for (const r of casinoRows) row(Number(r.userId)).casino = Number(r.pl) || 0
  return result
}

/** Which referees still have bets placed in [from, to) open, per product. */
export async function refereeOpenBetsDb(
  tenant: string,
  refereeIds: readonly number[],
  from: Date,
  to: Date
): Promise<Map<number, { casino: boolean; sports: boolean }>> {
  const result = new Map<number, { casino: boolean; sports: boolean }>()
  if (refereeIds.length === 0) return result
  const ids = [...refereeIds]
  const [sportsRows, casinoRows] = await Promise.all([
    db
      .select({ userId: sportsBets.userId })
      .from(sportsBets)
      .where(
        and(
          eq(sportsBets.tenant, tenant),
          inArray(sportsBets.userId, ids),
          inArray(sportsBets.status, ['matched', 'unmatched']),
          gte(sportsBets.createdAt, from),
          lt(sportsBets.createdAt, to)
        )
      )
      .groupBy(sportsBets.userId),
    db
      .select({ userId: casinoBets.userId })
      .from(casinoBets)
      .where(
        and(
          eq(casinoBets.tenant, tenant),
          inArray(casinoBets.userId, ids),
          eq(casinoBets.walletType, 'cash'),
          inArray(casinoBets.status, ['pending', 'active']),
          gte(casinoBets.createdAt, from),
          lt(casinoBets.createdAt, to)
        )
      )
      .groupBy(casinoBets.userId),
  ])
  const row = (userId: number) => {
    const existing = result.get(userId)
    if (existing) return existing
    const fresh = { casino: false, sports: false }
    result.set(userId, fresh)
    return fresh
  }
  for (const r of sportsRows) row(Number(r.userId)).sports = true
  for (const r of casinoRows) row(Number(r.userId)).casino = true
  return result
}

/** The week's Weekly Losing earnings already written, as `${ruleId}:${refereeId}`. */
export async function paidWeeklyLosingKeysDb(tenant: string, periodFrom: string): Promise<Set<string>> {
  const rows = await db
    .select({ ruleId: referralEarnings.ruleId, refereeId: referralEarnings.refereeId })
    .from(referralEarnings)
    .where(
      and(
        eq(referralEarnings.tenant, tenant),
        sql`(${referralEarnings.eventData}->>'eventType') = 'weekly_losing'`,
        sql`(${referralEarnings.eventData}->>'periodFrom') = ${periodFrom}`
      )
    )
  return new Set(rows.map((r) => `${r.ruleId}:${r.refereeId}`))
}

export interface WeeklyLosingEarningInput {
  attributionId: number
  ruleId: number
  ruleType: string
  referrerId: number
  refereeId: number
  amount: number
  currency: string
  eventData: {
    eventType: 'weekly_losing'
    refereeId: number
    periodFrom: string
    periodTo: string
    casinoPl: number
    sportsPl: number
    lossBase: number
    percent: number
  }
}

/**
 * Writes the week's earning, or nothing when that rule, referee and week already has one (unique index
 * referral_earnings_weekly_losing_unique, 0032). Returns the new row, or null.
 */
export async function insertWeeklyLosingEarningDb(tenant: string, input: WeeklyLosingEarningInput) {
  const rows = await db
    .insert(referralEarnings)
    .values({
      tenant,
      attributionId: input.attributionId,
      ruleId: input.ruleId,
      referrerId: input.referrerId,
      refereeId: input.refereeId,
      tier: 1,
      ruleType: input.ruleType as any,
      grossAmount: String(input.amount),
      netAmount: String(input.amount),
      currency: input.currency,
      eventData: input.eventData,
    })
    .onConflictDoNothing()
    .returning()
  return rows[0] ?? null
}
