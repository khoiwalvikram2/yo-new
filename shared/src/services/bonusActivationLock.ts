import { and, asc, eq } from 'drizzle-orm'
import { bonusAwards, wallets } from '../db/schema.js'

/**
 * One active bonus at a time, race-safe (owner, 2026-12-12).
 *
 * The activation and switch cores (bonusAwardActivation.ts, bonusAwardSwitch.ts), which serve the player app and the
 * admin panel alike, serialize per player: the first statement of their transaction locks the player's wallet row,
 * and only under that lock do they read the player's active card. Two claims at the same moment (two cards of
 * different deposits, an activation and a switch, two switches) therefore run one after the other, and the second
 * sees the first one's card. The wallet row is also where the claim's money goes, so its balances are read here,
 * under the lock, instead of from a read made before the transaction.
 *
 * The wallet is locked before any card: the order the bet paths, the expiry job (bonusExpiry.ts) and the main-wallet
 * release take, so a claim cannot deadlock them.
 */

export type LockedBonusWallet = { id: number; cash: string | null; bonus: string | null; exposure: string | null }

/** Thrown when the player has no wallet row to lock; the cores create it (ensureWallet) before the transaction. */
export const BONUS_WALLET_NOT_FOUND_MESSAGE = 'Wallet not found'

/**
 * The first statement of an activation or switch transaction: locks the player's wallet row (FOR UPDATE) until the
 * transaction ends and returns its balances. The lowest-id row of the tenant, the one adjustWalletDb and the expiry
 * job lock (wallets has no unique (user_id, tenant)).
 */
export async function lockPlayerWalletForBonusClaim(
  tx: any,
  params: { userId: number; tenant: string },
): Promise<LockedBonusWallet> {
  const [wallet]: LockedBonusWallet[] = await tx
    .select({ id: wallets.id, cash: wallets.cash, bonus: wallets.bonus, exposure: wallets.exposure })
    .from(wallets)
    .where(and(eq(wallets.userId, params.userId), eq(wallets.tenant, params.tenant)))
    .orderBy(asc(wallets.id))
    .limit(1)
    .for('update')
  if (!wallet) throw new Error(BONUS_WALLET_NOT_FOUND_MESSAGE)
  return wallet
}

export type ActiveBonusAwardRow = {
  id: number
  amount: string | null
  currency: string | null
  campaignId: number
  wageringWallet: string | null
}

/** The player's active card, if any. Inside a claim's transaction, call it after lockPlayerWalletForBonusClaim. */
export async function findActiveBonusAward(db: any, userId: number): Promise<ActiveBonusAwardRow | undefined> {
  const rows: ActiveBonusAwardRow[] = await db
    .select({
      id: bonusAwards.id,
      amount: bonusAwards.amount,
      currency: bonusAwards.currency,
      campaignId: bonusAwards.campaignId,
      wageringWallet: bonusAwards.wageringWallet,
    })
    .from(bonusAwards)
    .where(and(eq(bonusAwards.userId, userId), eq(bonusAwards.status, 'active')))
    .orderBy(asc(bonusAwards.id))
    .limit(1)
  return rows[0]
}
