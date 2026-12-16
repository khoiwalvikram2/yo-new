/**
 * Bonus wagering contributions (migration 0027, owner approved 2026-12-12).
 *
 * Every stake that counts toward a card's wagering is recorded as one bonus_wagering_contributions row per
 * (award_id, bet_ref), in the same transaction as the card's wagering:
 *  - no double counting: a re-settled or re-declared result, or a repeated provider callback, finds the row and counts
 *    nothing more (insert ... on conflict; the card is only written when the row was recorded now);
 *  - reversal: a sports rollback, a Matka rollback or a casino rollback / refund takes the recorded amount back while
 *    the card is still active, and marks the row reversed, so a later settlement of the same bet counts it once again.
 *    A card that is no longer active keeps its wagering: a completed card's release stays paid (no claw-back) and the
 *    result correction goes ahead;
 *  - atomic: the card's wagering is incremented in SQL (current_wagering + x, guarded on status 'active') and the card
 *    completes in that same UPDATE, so only the one statement that moves it from active to completed sees
 *    'completed' come back, and only that caller releases the bonus.
 * Every write runs after the player's wallet row is locked, then the card row: the order the bet paths and the expiry
 * job take (bonusExpiry.ts), so concurrent bets of one player are serialised and cannot lose an update.
 *
 * bet_ref formats (stable across retries and re-settlement):
 *  - sports:  'sports:<sports_bets.id>'
 *  - Matka:   'matka:<matka_bets.id>'
 *  - casino:  'casino:<provider>:<casino_bets.id>' for the (first) bet row whose stake is counted (gap, gmag, qtech,
 *             tool); PGA counts a round's valid stake as it grows: 'casino:pga:<casino_bets.id>:<txId>'.
 * A bet settled before 0027 has no row: its rollback reverses nothing (Matka bonus-wallet bets, which name their card,
 * keep the reversal they always had; see reverseCardWagering's legacyAmount).
 */
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { bonusAwards, bonusWageringContributions, wallets } from '../db/schema.js'
import { resolveDb, type SharedDb } from '../db/registry.js'

export const sportsBetRef = (betId: string): string => `sports:${betId}`
export const matkaBetRef = (betId: string): string => `matka:${betId}`
/** 'casino:<provider>:<casino_bets.id>', with ':<part>' when one bet row counts more than once (PGA's txId). */
export const casinoBetRef = (provider: string, betId: string, part?: string): string =>
  part ? `casino:${provider}:${betId}:${part}` : `casino:${provider}:${betId}`

/** When a casino round was placed: its earliest stake row (a card counts only bets placed after its activation). */
export function roundPlacedAt(rows: { createdAt?: Date | string | null }[]): Date | null {
  let first: Date | null = null
  for (const row of rows) {
    if (row.createdAt == null) continue
    const at = new Date(row.createdAt)
    if (Number.isFinite(at.getTime()) && (first == null || at < first)) first = at
  }
  return first
}

/** A wagering amount as the money columns store it: two decimals, as a decimal string. */
export function wageringDecimal(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2)
}

/** Lock the player's wallet row: every wagering write takes it before the card row (bonusExpiry.ts lock order). */
export async function lockPlayerWallet(tx: SharedDb, userId: number, tenant: string): Promise<void> {
  await tx
    .select({ id: wallets.id })
    .from(wallets)
    .where(and(eq(wallets.userId, userId), eq(wallets.tenant, tenant)))
    .for('update')
}

/** Lock the card row; true when it is (still) active. */
export async function lockActiveCard(tx: SharedDb, awardId: number): Promise<boolean> {
  const rows = await tx
    .select({ id: bonusAwards.id })
    .from(bonusAwards)
    .where(and(eq(bonusAwards.id, awardId), eq(bonusAwards.status, 'active')))
    .for('update')
  return Array.isArray(rows) && rows.length > 0
}

/**
 * Record that `betRef` counts `amount` toward card `awardId`. True when it was recorded now: a new row, or a row a
 * rollback had reversed (counted again). False when the bet already counts toward this card: count nothing.
 */
export async function claimWageringContribution(tx: SharedDb, awardId: number, betRef: string, amount: string): Promise<boolean> {
  const rows = await tx
    .insert(bonusWageringContributions)
    .values({ awardId, betRef, amount })
    .onConflictDoUpdate({
      target: [bonusWageringContributions.awardId, bonusWageringContributions.betRef],
      set: { amount, reversedAt: null },
      setWhere: isNotNull(bonusWageringContributions.reversedAt),
    })
    .returning({ id: bonusWageringContributions.id })
  return Array.isArray(rows) && rows.length > 0
}

export type CardWageringWrite = { id: number; currentWagering: string | null; wageringReq: string | null; status: string }

/**
 * current_wagering = current_wagering + amount on a card that is still active, in one statement; the card completes in
 * the same statement when it reaches a positive requirement. Null when the card is no longer active (nothing written).
 * A returned status of 'completed' means this call completed the card: only then may the caller release the bonus.
 */
export async function addCardWagering(tx: SharedDb, awardId: number, amount: string): Promise<CardWageringWrite | null> {
  const next = sql`coalesce(${bonusAwards.currentWagering}, 0) + ${amount}::numeric`
  const rows = await tx
    .update(bonusAwards)
    .set({
      currentWagering: next,
      status: sql`case when coalesce(${bonusAwards.wageringReq}, 0) > 0 and ${next} >= ${bonusAwards.wageringReq} then ${'completed'}::bonus_award_status else ${bonusAwards.status} end`,
    })
    .where(and(eq(bonusAwards.id, awardId), eq(bonusAwards.status, 'active')))
    .returning({
      id: bonusAwards.id,
      currentWagering: bonusAwards.currentWagering,
      wageringReq: bonusAwards.wageringReq,
      status: bonusAwards.status,
    })
  return Array.isArray(rows) && rows[0] ? (rows[0] as CardWageringWrite) : null
}

/** current_wagering = greatest(current_wagering - amount, 0) on a card that is still active. True when written. */
export async function subtractCardWagering(tx: SharedDb, awardId: number, amount: string): Promise<boolean> {
  const rows = await tx
    .update(bonusAwards)
    .set({ currentWagering: sql`greatest(coalesce(${bonusAwards.currentWagering}, 0) - ${amount}::numeric, 0)` })
    .where(and(eq(bonusAwards.id, awardId), eq(bonusAwards.status, 'active')))
    .returning({ id: bonusAwards.id })
  return Array.isArray(rows) && rows.length > 0
}

/**
 * Take back what `betRef` counted toward card `awardId`, inside the caller's transaction, after the wallet lock. The card
 * must still be active (else nothing changes: a completed card keeps its wagering and its release, an expired or
 * cancelled one is over). The contribution row is marked reversed, so a later settlement of the bet counts it again.
 * `legacyAmount`: what the bet counted when it was settled before contributions were recorded (no row at all): the
 * amount is taken back and a reversed row is written, so the re-settlement counts it once. Returns the amount taken back.
 */
export async function reverseCardWagering(
  tx: SharedDb,
  args: { awardId: number; betRef: string; legacyAmount?: string },
): Promise<string | null> {
  if (!(await lockActiveCard(tx, args.awardId))) return null
  const claimed: { amount: string }[] = await tx
    .update(bonusWageringContributions)
    .set({ reversedAt: new Date() })
    .where(
      and(
        eq(bonusWageringContributions.awardId, args.awardId),
        eq(bonusWageringContributions.betRef, args.betRef),
        isNull(bonusWageringContributions.reversedAt),
      ),
    )
    .returning({ amount: bonusWageringContributions.amount })
  let amount = Array.isArray(claimed) && claimed[0] ? String(claimed[0].amount) : null
  if (amount == null && args.legacyAmount != null) {
    const legacy: { id: number }[] = await tx
      .insert(bonusWageringContributions)
      .values({ awardId: args.awardId, betRef: args.betRef, amount: args.legacyAmount, reversedAt: new Date() })
      .onConflictDoNothing()
      .returning({ id: bonusWageringContributions.id })
    if (Array.isArray(legacy) && legacy.length > 0) amount = args.legacyAmount
  }
  if (amount == null) return null
  await subtractCardWagering(tx, args.awardId, amount)
  return amount
}

/**
 * Reverse a bet's wagering on every card it counted toward (a sports result rollback, a Matka cash bet's rollback, a
 * casino rollback / refund). `betRef` names one bet; `betRefPrefix` every contribution whose bet_ref starts with it (a
 * PGA round's growths). Runs in its own transaction (a savepoint inside the caller's), wallet row first. Returns how
 * many unreversed contributions it found (0 for a bet counted before 0027, or never counted; a found row of a card that
 * is no longer active is counted but left as it is). Never throws: a result correction must not fail because a bonus
 * card could not be updated (logged instead, and 0 returned).
 */
export async function reverseBonusWagering(
  db: SharedDb | undefined,
  args: { userId: number; tenant: string; betRef?: string; betRefPrefix?: string },
): Promise<number> {
  const dbInstance = resolveDb(db)
  if (!dbInstance || (!args.betRef && !args.betRefPrefix)) return 0
  const refMatch = args.betRef
    ? eq(bonusWageringContributions.betRef, args.betRef)
    : sql`left(${bonusWageringContributions.betRef}, ${args.betRefPrefix!.length}) = ${args.betRefPrefix}`
  try {
    // The read too runs inside the transaction (a savepoint in the caller's): any failure here rolls back to it and
    // leaves the caller's result correction able to go on.
    return await dbInstance.transaction(async (tx: SharedDb) => {
      const rows: { awardId: number; betRef: string }[] = await tx
        .select({ awardId: bonusWageringContributions.awardId, betRef: bonusWageringContributions.betRef })
        .from(bonusWageringContributions)
        .innerJoin(bonusAwards, eq(bonusAwards.id, bonusWageringContributions.awardId))
        .where(and(eq(bonusAwards.userId, args.userId), refMatch, isNull(bonusWageringContributions.reversedAt)))
      if (!Array.isArray(rows) || rows.length === 0) return 0
      await lockPlayerWallet(tx, args.userId, args.tenant)
      for (const row of rows) await reverseCardWagering(tx, { awardId: row.awardId, betRef: row.betRef })
      return rows.length
    })
  } catch (error: any) {
    console.error(`[bonusWagering] failed to reverse ${args.betRef ?? args.betRefPrefix + '*'} for user ${args.userId} (${args.tenant}):`, error?.message ?? error)
    return 0
  }
}
