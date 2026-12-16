import { and, eq, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { wallets, ledgerEntries, walletLedger } from '@shared/db/schema.js'
import { getWalletByUserIdWithExecutor, ensureWalletWithExecutor } from './userRepo.js'
import { createWalletLedgerEntry } from '@shared/services/walletLedgerService.js'
import { forfeitBonusMoneyIfCardClosed } from '@shared/services/bonusLateWin.js'

type Executor = typeof db

export type CasinoWalletType = 'cash' | 'bonus' | 'referralBonus'

export interface CasinoLedgerMeta {
  type: 'casino_bet' | 'casino_win' | 'casino_rollback' | 'casino_payup' | 'bonus_to_cash' | 'referral_balance_to_cash'
  remark?: string
  transactionId?: string
  roundId?: string
  bonusAwardId?: number
  campaignId?: number
  [key: string]: unknown
}

/**
 * Raw balance for the given wallet type (for actual DB updates).
 */
function getBalanceForWalletType(wallet: { cash?: string | null; bonus?: string | null; referralBonus?: string | null }, walletType: CasinoWalletType): number {
  if (walletType === 'cash') return Number(wallet.cash ?? 0)
  if (walletType === 'bonus') return Number(wallet.bonus ?? 0)
  return Number(wallet.referralBonus ?? 0)
}

/**
 * Ledger display balance: for cash use available (cash - exposure) for timeline continuity; for others use raw.
 */
function getLedgerBalanceForWalletType(
  wallet: { cash?: string | null; bonus?: string | null; referralBonus?: string | null; exposure?: string | null },
  walletType: CasinoWalletType
): number {
  if (walletType === 'cash') {
    return Math.max(0, getCasinoSpendableCashBalance(wallet))
  }
  if (walletType === 'bonus') return Number(wallet.bonus ?? 0)
  return Number(wallet.referralBonus ?? 0)
}

/** Spendable cash for casino debit (GAP / bet-tool): raw cash minus sports exposure. */
export function getCasinoSpendableCashBalance(wallet: {
  cash?: string | null
  exposure?: string | null
}): number {
  const cash = Number(wallet.cash ?? 0)
  const exposure = Number(wallet.exposure ?? 0)
  return cash - exposure
}

/** Throws if stake exceeds spendable cash (same rule as GAP cash path). */
export function assertCasinoCashStakeWithinSpendable(
  wallet: { cash?: string | null; exposure?: string | null },
  stake: number
): void {
  const available = getCasinoSpendableCashBalance(wallet)
  if (stake > available) {
    throw new Error(
      `Insufficient available balance for casino stake. Available: ${available.toFixed(2)}, required: ${stake.toFixed(2)}`
    )
  }
}

export async function debitWalletForCasino(
  executor: Executor,
  userId: number,
  tenant: string,
  amount: number,
  walletType: CasinoWalletType,
  meta: CasinoLedgerMeta,
  currency = 'INR'
): Promise<number> {
  const walletRow = await ensureWalletWithExecutor(executor, userId, tenant, currency)
  await executor.execute(sql`SELECT id FROM wallets WHERE id = ${walletRow.id} FOR UPDATE`)
  const [lockedDebit] = await executor.select().from(wallets).where(eq(wallets.id, walletRow.id))
  const wallet = lockedDebit ?? walletRow
  const balanceBefore = getBalanceForWalletType(wallet, walletType)
  // A cash stake may take only free chips: cash minus the sports liability held as exposure,
  // re-checked here under the row lock. GAP and GMAG check the same figure on a wallet read
  // taken before this lock, so two stakes at once (or a sports bet raising exposure meanwhile)
  // could otherwise leave cash below the exposure it must cover. Credit players (D/W chips)
  // stake from cash too. Never more lenient than the raw cash check this replaces.
  const available = walletType === 'cash'
    ? Math.min(balanceBefore, Math.round(getCasinoSpendableCashBalance(wallet) * 100) / 100)
    : balanceBefore
  if (available < amount) {
    throw new Error(`Insufficient balance for casino debit (available ${available.toFixed(2)}, required ${amount.toFixed(2)})`)
  }
  const balanceAfter = balanceBefore - amount
  const ledgerBefore = walletType === 'cash' ? getLedgerBalanceForWalletType(wallet, walletType) : balanceBefore
  const ledgerAfter = walletType === 'cash' ? ledgerBefore - amount : balanceAfter
  if (walletType === 'cash') {
    await executor.update(wallets).set({ cash: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  } else if (walletType === 'bonus') {
    await executor.update(wallets).set({ bonus: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  } else {
    await executor.update(wallets).set({ referralBonus: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  }
  await executor.insert(ledgerEntries).values({
    tenant,
    walletId: wallet.id,
    type: 'debit',
    amount: String(amount),
    balanceBefore: String(balanceBefore),
    balanceAfter: String(balanceAfter),
    meta: meta as Record<string, unknown>,
  })
  const wlType = walletType === 'cash' ? 'cash' : walletType === 'bonus' ? 'bonus' : 'referralBonus'
  await createWalletLedgerEntry(executor, {
    tenant,
    walletId: wallet.id,
    userId,
    walletType: wlType,
    category: 'casino_bet',
    direction: 'debit',
    amount,
    balanceBefore: ledgerBefore,
    balanceAfter: ledgerAfter,
    description: 'Casino bet',
    referenceType: 'casino_bet',
    referenceId: meta.transactionId ?? undefined,
    meta: meta as Record<string, unknown>,
  })
  return balanceAfter
}

/**
 * Bet-tool / integration delete: put stake back on the wallet without creating new ledger rows.
 * Removes the original placement lines from `ledger_entries` and `wallet_ledger` (casino_bet debit).
 */
export async function restoreCasinoStakeAndStripPlacementLedgers(
  executor: Executor,
  userId: number,
  tenant: string,
  stake: number,
  walletType: CasinoWalletType,
  transactionId: string | null | undefined
): Promise<void> {
  if (!Number.isFinite(stake) || stake <= 0) return
  const tid = transactionId?.trim()
  if (!tid) {
    throw new Error('transactionId is required to restore stake and remove placement ledger rows')
  }
  const walletRow = await getWalletByUserIdWithExecutor(executor, userId, tenant)
  if (!walletRow) {
    throw new Error('Wallet not found')
  }
  await executor.execute(sql`SELECT id FROM wallets WHERE id = ${walletRow.id} FOR UPDATE`)
  const [lockedRestore] = await executor.select().from(wallets).where(eq(wallets.id, walletRow.id))
  const wallet = lockedRestore ?? walletRow
  const before = getBalanceForWalletType(wallet, walletType)
  const after = before + stake
  if (walletType === 'cash') {
    await executor.update(wallets).set({ cash: String(after) }).where(eq(wallets.id, wallet.id))
  } else if (walletType === 'bonus') {
    await executor.update(wallets).set({ bonus: String(after) }).where(eq(wallets.id, wallet.id))
  } else {
    await executor.update(wallets).set({ referralBonus: String(after) }).where(eq(wallets.id, wallet.id))
  }

  await executor.delete(ledgerEntries).where(
    and(
      eq(ledgerEntries.walletId, wallet.id),
      eq(ledgerEntries.tenant, tenant),
      sql`${ledgerEntries.meta}->>'type' = 'casino_bet'`,
      sql`${ledgerEntries.meta}->>'transactionId' = ${tid}`
    )
  )

  const wlConds = [
    eq(walletLedger.walletId, wallet.id),
    eq(walletLedger.tenant, tenant),
    eq(walletLedger.category, 'casino_bet'),
    eq(walletLedger.direction, 'debit'),
    eq(walletLedger.referenceType, 'casino_bet'),
    eq(walletLedger.referenceId, tid),
  ]
  await executor.delete(walletLedger).where(and(...wlConds))
}

export async function creditWalletForCasino(
  executor: Executor,
  userId: number,
  tenant: string,
  amount: number,
  walletType: CasinoWalletType,
  meta: CasinoLedgerMeta
): Promise<number> {
  const walletRow = await getWalletByUserIdWithExecutor(executor, userId, tenant)
  if (!walletRow) {
    throw new Error('Wallet not found')
  }
  await executor.execute(sql`SELECT id FROM wallets WHERE id = ${walletRow.id} FOR UPDATE`)
  const [lockedCredit] = await executor.select().from(wallets).where(eq(wallets.id, walletRow.id))
  const wallet = lockedCredit ?? walletRow
  const balanceBefore = getBalanceForWalletType(wallet, walletType)
  const balanceAfter = balanceBefore + amount
  const ledgerBefore = walletType === 'cash' ? getLedgerBalanceForWalletType(wallet, walletType) : balanceBefore
  const ledgerAfter = walletType === 'cash' ? ledgerBefore + amount : balanceAfter
  if (walletType === 'cash') {
    await executor.update(wallets).set({ cash: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  } else if (walletType === 'bonus') {
    await executor.update(wallets).set({ bonus: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  } else {
    await executor.update(wallets).set({ referralBonus: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  }
  await executor.insert(ledgerEntries).values({
    tenant,
    walletId: wallet.id,
    type: 'credit',
    amount: String(amount),
    balanceBefore: String(balanceBefore),
    balanceAfter: String(balanceAfter),
    meta: meta as Record<string, unknown>,
  })
  const wlType = walletType === 'cash' ? 'cash' : walletType === 'bonus' ? 'bonus' : 'referralBonus'
  const category = meta.type === 'casino_rollback' ? 'casino_rollback' : meta.type === 'bonus_to_cash' ? 'bonus_transfer' : 'casino_win'
  await createWalletLedgerEntry(executor, {
    tenant,
    walletId: wallet.id,
    userId,
    walletType: wlType,
    category,
    direction: 'credit',
    amount,
    balanceBefore: ledgerBefore,
    balanceAfter: ledgerAfter,
    description: meta.type === 'casino_rollback' ? 'Casino rollback' : meta.type === 'bonus_to_cash' ? 'Bonus to cash' : 'Casino win',
    referenceType: meta.type,
    referenceId: meta.transactionId ?? undefined,
    meta: meta as Record<string, unknown>,
  })
  return balanceAfter
}

/** The bet a casino payout belongs to, for the late-bonus-money rule (bonusLateWin.ts). */
export interface CasinoPayoutBet {
  /** bonusWageringContributions.ts format, e.g. 'casino:gap:<casino_bets.id>'. */
  betRef: string
  /** The card the bet was staked on (casino_bets.bonus_award_id), when it records one. */
  bonusAwardId?: number | null
  /** When the bet (round) was placed: its first stake. */
  placedAt?: Date | string | null
  kind: 'win' | 'refund'
  provider: string
}

/**
 * Pay a casino win or refund into the wallet the stake came from (creditWalletForCasino), except bonus-wallet money
 * whose bonus card (the one that funded the bet) expired or was forfeited (owner 2026-12-12): that goes to no wallet, a
 * ledger note (meta.type 'bonus_win_forfeited') records it, and { credited: false } comes back. Cash and referral-bonus
 * money, and bonus money of a card that is active or completed, or that no card funded, are credited exactly as before.
 */
export async function creditCasinoPayout(
  executor: Executor,
  userId: number,
  tenant: string,
  amount: number,
  walletType: CasinoWalletType,
  meta: CasinoLedgerMeta,
  bet: CasinoPayoutBet
): Promise<{ credited: boolean; balanceAfter: number | null }> {
  if (walletType === 'bonus' && amount > 0) {
    const forfeited = await forfeitBonusMoneyIfCardClosed(executor as any, {
      userId,
      tenant,
      bonusAwardId: bet.bonusAwardId ?? null,
      placedAt: bet.placedAt ?? null,
      amount,
      betRef: bet.betRef,
      domain: 'casino',
      kind: bet.kind,
      meta: { transactionId: meta.transactionId, roundId: meta.roundId, provider: bet.provider },
    })
    if (forfeited) return { credited: false, balanceAfter: null }
  }
  return { credited: true, balanceAfter: await creditWalletForCasino(executor, userId, tenant, amount, walletType, meta) }
}

export async function creditReferralBalanceForCasino(
  executor: Executor,
  userId: number,
  tenant: string,
  amount: number,
  meta: CasinoLedgerMeta
): Promise<number> {
  const walletRow = await getWalletByUserIdWithExecutor(executor, userId, tenant)
  if (!walletRow) {
    throw new Error('Wallet not found')
  }
  await executor.execute(sql`SELECT id FROM wallets WHERE id = ${walletRow.id} FOR UPDATE`)
  const [lockedRef] = await executor.select().from(wallets).where(eq(wallets.id, walletRow.id))
  const wallet = lockedRef ?? walletRow
  const balanceBefore = Number(wallet.referralBalance ?? 0)
  const balanceAfter = balanceBefore + amount
  await executor.update(wallets).set({ referralBalance: String(balanceAfter) }).where(eq(wallets.id, wallet.id))
  await executor.insert(ledgerEntries).values({
    tenant,
    walletId: wallet.id,
    type: 'credit',
    amount: String(amount),
    balanceBefore: String(balanceBefore),
    balanceAfter: String(balanceAfter),
    meta: meta as Record<string, unknown>,
  })
  await createWalletLedgerEntry(executor, {
    tenant,
    walletId: wallet.id,
    userId,
    walletType: 'referralBalance',
    category: 'referral_transfer',
    direction: 'credit',
    amount,
    balanceBefore,
    balanceAfter,
    description: 'Casino win to referral balance',
    referenceType: 'casino_win',
    referenceId: meta.transactionId ?? undefined,
    meta: meta as Record<string, unknown>,
  })
  return balanceAfter
}
