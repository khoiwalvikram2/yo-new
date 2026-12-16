/**
 * Late bonus money (owner 2026-12-12: "winnings are forfeited when the bet's bonus card was EXPIRED or FORFEITED before
 * the bet settled").
 *
 * A bonus-wallet bet's win, or its stake coming back on a void / refund, goes into no wallet only when the card that
 * funded the bet can be identified and it is now expired or cancelled (forfeited). Everything else is credited exactly
 * as before: a card that completed (its wagering done), a card that is still active, and a bet no card covered (a
 * manual bonus-wallet credit, an instant-OTP pass-through, money from before cards, a card row that no longer exists).
 *
 * The card that funded the bet (bonusCardOfBet):
 *  - the bet names it (Matka bonusAwardId; casino casino_bets.bonus_award_id): that card;
 *  - otherwise, given when the bet was placed: the bonus-wallet card (wagering_wallet null or 'bonus') of the tenant
 *    that was active then: activated at or before it and still active, or ended (completed_at, else the admin status
 *    stamp) after it; the one activated last. A card with no recorded end time that is no longer active is not taken
 *    (its end cannot be placed, so the bet is credited as before);
 *  - neither: none.
 *
 * A result rollback of a paid win takes nothing back when that card has ended (completed: released into cash; expired /
 * cancelled: emptied): cardHasEnded. The same bet's re-declared win is then not paid twice: the caller knows what the
 * bet already holds and records that part as already paid (reason 'already_paid') instead of crediting it.
 *
 * The ledger note (one approach for every domain): one ledger_entries row, type 'void', amount 0, balance_before =
 * balance_after = the bonus wallet's balance (nothing moves; the same shape as a sports void settlement row), with
 * meta { type: 'bonus_win_forfeited', kind: 'win' | 'refund', reason: 'card_ended' | 'already_paid', betRef,
 * bonusAwardId, forfeitedAmount, walletType: 'bonus', domain, remark } plus the caller's own references (betId,
 * transactionId, roundId, provider). No wallet_ledger row: the wallet statement shows money that moved, and none did.
 */
import { and, desc, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { bonusAwards, bonusCampaigns, ledgerEntries, wallets } from '../db/schema.js'
import type { SharedDb } from '../db/registry.js'

export const BONUS_WIN_FORFEITED_META_TYPE = 'bonus_win_forfeited'

export interface BonusWalletBet {
  userId: number
  tenant: string
  /** The card the bet was staked on, when the bet records it. */
  bonusAwardId?: number | null
  /** When the bet was placed (a casino round: its first stake). Leave out to identify the card by bonusAwardId only. */
  placedAt?: Date | string | null
}

/** The card that funded a bonus-wallet bet, and its status now. */
export interface BonusCardOfBet {
  awardId: number
  status: string
}

/** The card that funded this bonus-wallet bet (see the file comment), or null when none can be identified. */
export async function bonusCardOfBet(db: SharedDb, bet: BonusWalletBet): Promise<BonusCardOfBet | null> {
  const ofTenant = (q: any) =>
    q.innerJoin(bonusCampaigns, and(eq(bonusCampaigns.id, bonusAwards.campaignId), eq(bonusCampaigns.tenant, bet.tenant)))
  if (bet.bonusAwardId != null) {
    const [card]: { id: number; status: string }[] = await ofTenant(
      db.select({ id: bonusAwards.id, status: bonusAwards.status }).from(bonusAwards),
    )
      .where(and(eq(bonusAwards.id, bet.bonusAwardId), eq(bonusAwards.userId, bet.userId)))
      .limit(1)
    return card ? { awardId: card.id, status: card.status } : null
  }
  const placedAt = bet.placedAt != null ? new Date(bet.placedAt) : null
  if (!placedAt || !Number.isFinite(placedAt.getTime())) return null
  const [card]: { id: number; status: string }[] = await ofTenant(
    db.select({ id: bonusAwards.id, status: bonusAwards.status }).from(bonusAwards),
  )
    .where(
      and(
        eq(bonusAwards.userId, bet.userId),
        or(isNull(bonusAwards.wageringWallet), eq(bonusAwards.wageringWallet, 'bonus')),
        and(isNotNull(bonusAwards.activatedAt), lte(bonusAwards.activatedAt, placedAt)),
        or(
          eq(bonusAwards.status, 'active'),
          sql`coalesce(${bonusAwards.completedAt}, ${bonusAwards.adminStatusUpdatedAt}) > ${placedAt.toISOString()}::timestamptz`,
        ),
      ),
    )
    .orderBy(desc(bonusAwards.activatedAt), desc(bonusAwards.id))
    .limit(1)
  return card ? { awardId: card.id, status: card.status } : null
}

/** A card whose bets' late money is forfeited: expired, or cancelled (forfeited by the player, switched away, revoked). */
export function cardForfeitsBonusMoney(card: BonusCardOfBet | null): boolean {
  return card != null && (card.status === 'expired' || card.status === 'cancelled')
}

/** A card that no longer holds its bets' money (completed: released into cash; expired / cancelled: emptied). */
export function cardHasEnded(card: BonusCardOfBet | null): boolean {
  return card != null && (card.status === 'completed' || card.status === 'expired' || card.status === 'cancelled')
}

export interface ForfeitBonusMoneyArgs extends BonusWalletBet {
  /** The money that would have gone into the bonus wallet (gross win, or the stake coming back). */
  amount: number | string
  /** The bet (bonusWageringContributions.ts formats). */
  betRef: string
  domain: 'casino' | 'matka'
  kind: 'win' | 'refund'
  /** The caller's own references (betId, transactionId, roundId, provider). */
  meta?: Record<string, unknown>
}

/** Why the money went to no wallet: the card that funded the bet ended, or the bet already holds this win. */
export type ForfeitReason = 'card_ended' | 'already_paid'

type BonusWalletRow = { id: number; bonus: string | null }

async function lockBonusWallet(db: SharedDb, userId: number, tenant: string): Promise<BonusWalletRow | undefined> {
  const [wallet]: BonusWalletRow[] = await db
    .select({ id: wallets.id, bonus: wallets.bonus })
    .from(wallets)
    .where(and(eq(wallets.userId, userId), eq(wallets.tenant, tenant)))
    .limit(1)
    .for('update')
  return wallet
}

const REMARKS: Record<ForfeitReason, Record<'win' | 'refund', string>> = {
  card_ended: {
    win: 'Bonus win forfeited: the bonus card this bet was placed with expired or was forfeited',
    refund: 'Bonus stake refund forfeited: the bonus card this bet was placed with expired or was forfeited',
  },
  already_paid: {
    win: 'Re-declared bonus win not paid again: it was already paid before the result rollback, which took nothing back',
    refund: 'Bonus stake refund not paid again: it was already paid',
  },
}

/** Write the ledger note for money of a bonus-wallet bet that went to no wallet. Moves nothing. */
export async function recordForfeitedBonusMoney(
  db: SharedDb,
  args: ForfeitBonusMoneyArgs & { awardId: number | null; reason?: ForfeitReason },
  lockedWallet?: BonusWalletRow,
): Promise<void> {
  const wallet = lockedWallet ?? (await lockBonusWallet(db, args.userId, args.tenant))
  if (!wallet) return
  const balance = String(wallet.bonus ?? '0')
  const reason = args.reason ?? 'card_ended'
  await db.insert(ledgerEntries).values({
    tenant: args.tenant,
    walletId: wallet.id,
    type: 'void',
    amount: '0',
    balanceBefore: balance,
    balanceAfter: balance,
    meta: {
      ...(args.meta ?? {}),
      type: BONUS_WIN_FORFEITED_META_TYPE,
      kind: args.kind,
      reason,
      betRef: args.betRef,
      bonusAwardId: args.awardId,
      forfeitedAmount: Number(args.amount).toFixed(2),
      walletType: 'bonus',
      domain: args.domain,
      remark: REMARKS[reason][args.kind],
    } as Record<string, unknown>,
  })
}

/**
 * The rule in one call, for a payment into the bonus wallet: true when the money is forfeited (the card that funded the
 * bet expired or was forfeited; the note is written and the caller must credit nothing); false otherwise (the caller
 * pays as before) or when there is nothing to pay. The player's wallet row is locked first (wallet, then card: the
 * order of the expiry job, which zeroes the bonus wallet when it closes a card), so the card cannot close between this
 * check and the caller's credit.
 */
export async function forfeitBonusMoneyIfCardClosed(db: SharedDb, args: ForfeitBonusMoneyArgs): Promise<boolean> {
  if (!(Number(args.amount) > 0)) return false
  const wallet = await lockBonusWallet(db, args.userId, args.tenant)
  const card = await bonusCardOfBet(db, args)
  if (!cardForfeitsBonusMoney(card)) return false
  if (wallet) await recordForfeitedBonusMoney(db, { ...args, awardId: card!.awardId, reason: 'card_ended' }, wallet)
  return true
}
