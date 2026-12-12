import { and, asc, eq, ne, or, sql } from 'drizzle-orm'
import { bonusAwards } from '../db/schema.js'

/**
 * One bonus card per deposit (owner, 2026-12-12). One deposit can create several pending cards (one per eligible
 * deposit campaign, all with the same bonus_awards.deposit_ref); the player keeps one of them. Claiming a card
 * (activating it, instant cash included, or switching to it) cancels the deposit's other pending cards in the same
 * transaction. A card no deposit created (deposit_ref null) has no siblings.
 *
 * Used by activateBonusAwardCore and switchBonusAwardCore, which serve the player app and the admin panel alike.
 */

/** Same copy as the switch flow already used for a card that is gone or no longer pending. */
export const BONUS_CARD_NOT_PENDING_MESSAGE = 'Bonus not found or not in pending status'
/** A deposit one of whose cards was already taken: in practice a legacy group (migration 0024) from before this rule. */
export const BONUS_DEPOSIT_ALREADY_TAKEN_MESSAGE = 'A bonus of this deposit was already taken'
/** bonus_awards.admin_status_updated_by_remark on a card cancelled because another card of its deposit was chosen. */
export const DEPOSIT_SIBLING_CANCELLED_REMARK = 'Another bonus of the same deposit was chosen'

/**
 * The first statement of the transaction that claims a card. Locks the card and every other card of its deposit,
 * in id order, until the transaction ends, then checks under that lock that the card is still pending and that no
 * other card of the deposit was taken (active or completed). Two claims of cards of one deposit therefore run one
 * after the other: the second finds its card cancelled by the first and is refused before anything is credited.
 * Locking in id order means two such claims wait for each other instead of deadlocking.
 *
 * `replacingAwardId` is the active card a switch is about to cancel: when it belongs to the same deposit (a legacy
 * group) it does not count as taken, because the player still ends with one card of the deposit.
 *
 * Throws BONUS_CARD_NOT_PENDING_MESSAGE or BONUS_DEPOSIT_ALREADY_TAKEN_MESSAGE; returns the card's deposit_ref.
 */
export async function lockDepositCardForClaim(
  tx: any,
  params: { awardId: number; userId: number; replacingAwardId?: number | null },
): Promise<{ depositRef: string | null }> {
  const { awardId, userId, replacingAwardId } = params
  const rows: { id: number; status: string; depositRef: string | null }[] = await tx
    .select({ id: bonusAwards.id, status: bonusAwards.status, depositRef: bonusAwards.depositRef })
    .from(bonusAwards)
    .where(
      and(
        eq(bonusAwards.userId, userId),
        or(
          eq(bonusAwards.id, awardId),
          // deposit_ref never changes once a card exists, so reading the chosen card's ref unlocked is safe.
          sql`${bonusAwards.depositRef} = (SELECT chosen.deposit_ref FROM bonus_awards chosen WHERE chosen.id = ${awardId} AND chosen.user_id = ${userId})`,
        ),
      ),
    )
    .orderBy(asc(bonusAwards.id))
    .for('update')

  const chosen = rows.find((r) => r.id === awardId)
  if (!chosen || chosen.status !== 'pending') {
    throw new Error(BONUS_CARD_NOT_PENDING_MESSAGE)
  }
  const taken = rows.some(
    (r) => r.id !== awardId && r.id !== replacingAwardId && (r.status === 'active' || r.status === 'completed'),
  )
  if (taken) {
    throw new Error(BONUS_DEPOSIT_ALREADY_TAKEN_MESSAGE)
  }
  return { depositRef: chosen.depositRef ?? null }
}

/**
 * Inside the claim's transaction, after lockDepositCardForClaim: cancels the deposit's other cards that are still
 * pending, with a remark saying why. Returns the ids cancelled; none for a card no deposit created.
 */
export async function cancelDepositSiblingCards(
  tx: any,
  params: { awardId: number; userId: number; depositRef: string | null },
): Promise<number[]> {
  const { awardId, userId, depositRef } = params
  if (!depositRef) return []
  const now = new Date()
  const rows: { id: number }[] = await tx
    .update(bonusAwards)
    .set({
      status: 'cancelled',
      completedAt: now,
      adminStatusUpdatedAt: now,
      adminStatusUpdatedByRemark: DEPOSIT_SIBLING_CANCELLED_REMARK,
    })
    .where(
      and(
        eq(bonusAwards.userId, userId),
        eq(bonusAwards.depositRef, depositRef),
        ne(bonusAwards.id, awardId),
        eq(bonusAwards.status, 'pending'),
      ),
    )
    .returning({ id: bonusAwards.id })
  return rows.map((r) => r.id)
}
