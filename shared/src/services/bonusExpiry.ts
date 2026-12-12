import { DateTime } from 'luxon'
import { and, asc, eq, gte, sql, type SQL } from 'drizzle-orm'
import { bonusAwards, bonusCampaigns, ledgerEntries, wallets } from '../db/schema.js'
import { requireDb, type SharedDb } from '../db/registry.js'
import { createWalletLedgerEntry } from './walletLedgerService.js'
import { cardWageringWallet } from './bonusWageringWallet.js'
import { completesOnActivation, releaseZeroWageringCard } from './bonusZeroWagering.js'

/**
 * Bonus cards expire (client spec, owner approved 2026-12-12).
 *
 * A card's expiry is awardedAt + campaign.expiryBonusDays, counted in IST days: the rule the activation and switch
 * cores already used to refuse a card, and the date the player's card shows (bonusData expiresAt). A campaign with no
 * expiryBonusDays (or less than one day) never expires. A completed card never expires.
 *
 *  - A pending card past its expiry becomes 'expired' (remark BONUS_EXPIRED_BEFORE_ACTIVATION_REMARK). No money moves:
 *    a pending card was never credited.
 *  - An active card whose wagering is not complete (current_wagering < wagering_req) by its expiry becomes 'expired'
 *    (remark BONUS_EXPIRED_BEFORE_WAGERING_REMARK) and the player loses the bonus money still left: wallets.bonus is
 *    set to 0, as forfeitBonusAward does (a player has one active card at a time, so the bonus wallet is this card's),
 *    with a ledger_entries debit (meta.type bonus_expired) and a wallet_ledger row (category bonus_expired). Cash is
 *    never touched. An active card with wagering_req 0 has no wagering left and is not expired. A main-wallet card
 *    (Wagering Wallet 'main', bonusWageringWallet.ts) only becomes expired: its money was never in the bonus wallet.
 *
 * Safe to run twice and concurrently. The pending cards are expired by one UPDATE whose WHERE re-checks the status
 * (Postgres re-evaluates it on a row a concurrent claim changed). Each active card is expired in its own transaction
 * that locks the player's wallet row and then the card row, and re-checks the card under the lock; the bet paths
 * lock the wallet before they update the card (updateBonusWagering runs inside the bet's transaction), so the same
 * order cannot deadlock them. A card whose wagering completed meanwhile, or that another run already expired, is
 * left alone.
 *
 * Run every 15 minutes across all tenants (admin-backend bonusExpiryScheduler.ts) and lazily for one player at the
 * start of the player's bonusData query and activate / switch mutations (user-backend) and of the admin activate /
 * switch mutations.
 *
 * The same run releases the Roll Over cards stuck at Wagering 0 (bonusZeroWagering.ts, owner 2026-12-12): an active
 * Roll Over card with wagering_req 0 is completed and released per its release type (a 'main' card pays its amount
 * into the main wallet), whatever its expiry. Each in its own transaction that locks the wallet row, then the card
 * row, and re-checks the card under the lock, so a second or concurrent run finds it completed and releases nothing.
 */

export const BONUS_EXPIRED_BEFORE_ACTIVATION_REMARK = 'Expired before activation'
export const BONUS_EXPIRED_BEFORE_WAGERING_REMARK = 'Expired before wagering was complete'
/** Same copy as the activation and switch cores use for a card past its expiry. */
export const BONUS_EXPIRED_MESSAGE = 'Bonus has expired'

const IST = 'Asia/Kolkata'

/**
 * The instant a card expires, or null when it never does. Same rule as activateBonusAwardCore / switchBonusAwardCore:
 * whole days (part days dropped), at least one, added to awardedAt in IST.
 */
export function bonusAwardExpiresAt(awardedAt: Date | string | null | undefined, expiryBonusDays: unknown): Date | null {
  if (expiryBonusDays == null || awardedAt == null) return null
  const days = typeof expiryBonusDays === 'number' ? expiryBonusDays : Number(expiryBonusDays)
  if (!Number.isFinite(days) || days < 1) return null
  const awarded = DateTime.fromJSDate(new Date(awardedAt), { zone: IST })
  if (!awarded.isValid) return null
  return awarded.plus({ days: Math.floor(days) }).toJSDate()
}

/** True when the card is past its expiry at `now` (the cores refuse a card when now > expiry). */
export function isBonusAwardPastExpiry(awardedAt: Date | string | null | undefined, expiryBonusDays: unknown, now: Date): boolean {
  const expiresAt = bonusAwardExpiresAt(awardedAt, expiryBonusDays)
  return expiresAt != null && now.getTime() > expiresAt.getTime()
}

/** The same rule in SQL, for a statement that joins bonus_campaigns: expiry_bonus_days is an integer column. */
function pastExpirySql(now: Date): SQL {
  return and(
    gte(bonusCampaigns.expiryBonusDays, 1),
    sql`((${bonusAwards.awardedAt} AT TIME ZONE 'Asia/Kolkata') + make_interval(days => ${bonusCampaigns.expiryBonusDays})) AT TIME ZONE 'Asia/Kolkata' < ${now.toISOString()}::timestamptz`,
  ) as SQL
}

export type ExpireOverdueBonusAwardsOptions = {
  /** Only this player's cards (the lazy run). */
  userId?: number
  /** Only cards of this tenant's campaigns. */
  tenant?: string
  /** The run's clock; defaults to now. */
  now?: Date
  /** The db handle (or transaction) to run on; defaults to the application's registered handle. */
  tx?: SharedDb
}

export type ExpireOverdueBonusAwardsResult = {
  pendingExpired: { id: number; userId: number }[]
  activeExpired: { awardId: number; userId: number; tenant: string; bonusRemoved: number }[]
  /** Active Roll Over cards with Wagering 0 that this run completed and released (bonusZeroWagering.ts). */
  zeroWageringReleased: { awardId: number; userId: number; tenant: string }[]
  /** Active cards whose transaction failed; they are retried by the next run. */
  failed: number
}

export async function expireOverdueBonusAwards(opts: ExpireOverdueBonusAwardsOptions = {}): Promise<ExpireOverdueBonusAwardsResult> {
  const db = requireDb(opts.tx)
  const now = opts.now ?? new Date()
  const scope = (): SQL[] => [
    ...(opts.userId != null ? [eq(bonusAwards.userId, opts.userId)] : []),
    ...(opts.tenant != null ? [eq(bonusCampaigns.tenant, opts.tenant)] : []),
  ]

  const pending: { id: number; userId: number }[] = await db
    .update(bonusAwards)
    .set({
      status: 'expired',
      completedAt: now,
      adminStatusUpdatedAt: now,
      adminStatusUpdatedByRemark: BONUS_EXPIRED_BEFORE_ACTIVATION_REMARK,
    })
    .from(bonusCampaigns)
    .where(and(eq(bonusCampaigns.id, bonusAwards.campaignId), eq(bonusAwards.status, 'pending'), pastExpirySql(now), ...scope()))
    .returning({ id: bonusAwards.id, userId: bonusAwards.userId })

  const candidates: { id: number; userId: number; tenant: string }[] = await db
    .select({ id: bonusAwards.id, userId: bonusAwards.userId, tenant: bonusCampaigns.tenant })
    .from(bonusAwards)
    .innerJoin(bonusCampaigns, eq(bonusCampaigns.id, bonusAwards.campaignId))
    .where(
      and(
        eq(bonusAwards.status, 'active'),
        sql`coalesce(${bonusAwards.currentWagering}, 0) < coalesce(${bonusAwards.wageringReq}, 0)`,
        pastExpirySql(now),
        ...scope(),
      ),
    )
    .orderBy(asc(bonusAwards.id))

  const result: ExpireOverdueBonusAwardsResult = {
    pendingExpired: pending.map((r) => ({ id: r.id, userId: r.userId })),
    activeExpired: [],
    zeroWageringReleased: [],
    failed: 0,
  }
  for (const candidate of candidates) {
    try {
      const expired = await expireActiveAward(db, candidate, now)
      if (expired) result.activeExpired.push(expired)
    } catch (err) {
      result.failed++
      console.error(
        `[bonusExpiry] could not expire active bonus award ${candidate.id} (user ${candidate.userId}):`,
        err instanceof Error ? err.message : String(err),
      )
    }
  }

  // Roll Over cards stuck at Wagering 0: active, nothing to wager, never completed. Released whatever their expiry.
  const stuck: { id: number; userId: number; tenant: string }[] = await db
    .select({ id: bonusAwards.id, userId: bonusAwards.userId, tenant: bonusCampaigns.tenant })
    .from(bonusAwards)
    .innerJoin(bonusCampaigns, eq(bonusCampaigns.id, bonusAwards.campaignId))
    .where(
      and(
        eq(bonusAwards.status, 'active'),
        sql`coalesce(${bonusAwards.distributionType}, ${bonusCampaigns.distributionType}) = ${'roll_over'}`,
        sql`coalesce(${bonusAwards.wageringReq}, 0) <= 0`,
        ...scope(),
      ),
    )
    .orderBy(asc(bonusAwards.id))
  for (const card of stuck) {
    try {
      const released = await releaseStuckZeroWageringCard(db, card)
      if (released) result.zeroWageringReleased.push(released)
    } catch (err) {
      result.failed++
      console.error(
        `[bonusExpiry] could not release wagering-0 bonus award ${card.id} (user ${card.userId}):`,
        err instanceof Error ? err.message : String(err),
      )
    }
  }
  return result
}

async function releaseStuckZeroWageringCard(
  db: SharedDb,
  card: { id: number; userId: number; tenant: string },
): Promise<ExpireOverdueBonusAwardsResult['zeroWageringReleased'][number] | null> {
  return db.transaction(async (tx: any) => {
    // Wallet first, then the card: the order the bet paths and the activation take.
    const [wallet]: { id: number }[] = await tx
      .select({ id: wallets.id })
      .from(wallets)
      .where(and(eq(wallets.userId, card.userId), eq(wallets.tenant, card.tenant)))
      .orderBy(asc(wallets.id))
      .limit(1)
      .for('update')
    // No wallet to pay into: the release would pay nothing; the next run tries again.
    if (!wallet) return null

    const [award]: {
      id: number
      status: string
      wageringReq: string | null
      distributionTypeAward: string | null
      distributionTypeCampaign: string | null
    }[] = await tx
      .select({
        id: bonusAwards.id,
        status: bonusAwards.status,
        wageringReq: bonusAwards.wageringReq,
        distributionTypeAward: bonusAwards.distributionType,
        distributionTypeCampaign: bonusCampaigns.distributionType,
      })
      .from(bonusAwards)
      .innerJoin(bonusCampaigns, eq(bonusCampaigns.id, bonusAwards.campaignId))
      .where(and(eq(bonusAwards.id, card.id), eq(bonusAwards.userId, card.userId)))
      .limit(1)
      .for('update', { of: bonusAwards })

    // Re-checked under the lock: another run may have released it, or a forfeit / switch / revoke ended it, meanwhile.
    if (!award || award.status !== 'active') return null
    if (!completesOnActivation(award.distributionTypeAward ?? award.distributionTypeCampaign, award.wageringReq)) return null

    await releaseZeroWageringCard(tx, { userId: card.userId, tenant: card.tenant, awardId: card.id })
    return { awardId: card.id, userId: card.userId, tenant: card.tenant }
  })
}

async function expireActiveAward(
  db: SharedDb,
  candidate: { id: number; userId: number; tenant: string },
  now: Date,
): Promise<ExpireOverdueBonusAwardsResult['activeExpired'][number] | null> {
  return db.transaction(async (tx: any) => {
    // Wallet first, then the card: the order the bet paths take, so the two cannot deadlock.
    const [wallet]: { id: number; bonus: string | null }[] = await tx
      .select({ id: wallets.id, bonus: wallets.bonus })
      .from(wallets)
      .where(and(eq(wallets.userId, candidate.userId), eq(wallets.tenant, candidate.tenant)))
      .orderBy(asc(wallets.id))
      .limit(1)
      .for('update')

    const [award]: {
      id: number
      status: string
      campaignId: number
      currency: string | null
      currentWagering: string | null
      wageringReq: string | null
      awardedAt: Date | null
      expiryBonusDays: number | null
      wageringWallet: string | null
    }[] = await tx
      .select({
        id: bonusAwards.id,
        status: bonusAwards.status,
        campaignId: bonusAwards.campaignId,
        currency: bonusAwards.currency,
        currentWagering: bonusAwards.currentWagering,
        wageringReq: bonusAwards.wageringReq,
        awardedAt: bonusAwards.awardedAt,
        expiryBonusDays: bonusCampaigns.expiryBonusDays,
        wageringWallet: bonusAwards.wageringWallet,
      })
      .from(bonusAwards)
      .innerJoin(bonusCampaigns, eq(bonusCampaigns.id, bonusAwards.campaignId))
      .where(and(eq(bonusAwards.id, candidate.id), eq(bonusAwards.userId, candidate.userId)))
      .limit(1)
      .for('update', { of: bonusAwards })

    // Re-checked under the lock: the card's wagering may have completed, or another run expired it, meanwhile.
    if (!award || award.status !== 'active') return null
    if (!(Number(award.currentWagering ?? 0) < Number(award.wageringReq ?? 0))) return null
    if (!isBonusAwardPastExpiry(award.awardedAt, award.expiryBonusDays, now)) return null

    // A main-wallet card's money was never in the bonus wallet (bonusWageringWallet.ts): it only becomes expired.
    const holdsBonusWallet = cardWageringWallet(award.wageringWallet) === 'bonus'
    const bonusLeft = wallet && holdsBonusWallet ? Math.max(0, Number(wallet.bonus ?? 0)) : 0
    if (wallet && bonusLeft > 0) {
      await tx.update(wallets).set({ bonus: '0' }).where(eq(wallets.id, wallet.id))
      await tx.insert(ledgerEntries).values({
        tenant: candidate.tenant,
        walletId: wallet.id,
        type: 'debit',
        amount: String(bonusLeft),
        balanceBefore: String(bonusLeft),
        balanceAfter: '0',
        meta: {
          type: 'bonus_expired',
          bonusAwardId: award.id,
          campaignId: award.campaignId,
          currency: award.currency || 'INR',
          reason: BONUS_EXPIRED_BEFORE_WAGERING_REMARK,
        } as Record<string, unknown>,
      })
      await createWalletLedgerEntry(tx, {
        tenant: candidate.tenant,
        walletId: wallet.id,
        userId: candidate.userId,
        walletType: 'bonus',
        category: 'bonus_expired',
        direction: 'debit',
        amount: bonusLeft,
        balanceBefore: bonusLeft,
        balanceAfter: 0,
        description: 'Bonus expired (wagering not complete)',
        referenceType: 'bonus_award',
        referenceId: String(award.id),
        meta: { bonusAwardId: award.id, campaignId: award.campaignId },
      })
    }

    await tx
      .update(bonusAwards)
      .set({
        status: 'expired',
        completedAt: now,
        adminStatusUpdatedAt: now,
        adminStatusUpdatedByRemark: BONUS_EXPIRED_BEFORE_WAGERING_REMARK,
      })
      .where(and(eq(bonusAwards.id, award.id), eq(bonusAwards.status, 'active')))

    return { awardId: award.id, userId: candidate.userId, tenant: candidate.tenant, bonusRemoved: bonusLeft }
  })
}
