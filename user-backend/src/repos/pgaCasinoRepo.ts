import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { casinoApiProviders, casinoBets, ledgerEntries, pgaSessions, pgaTransactions, wallets } from '@shared/db/schema.js'
import { PGA_PROVIDER_KEY } from '@shared/casino/pgaApi.js'
import { createWalletLedgerEntry } from '@shared/services/walletLedgerService.js'
import { db } from '../db/client.js'
import type { CasinoBetRow } from './casinoBetsRepo.js'
import { ensureWalletWithExecutor } from './userRepo.js'

/**
 * PGA-only reads and writes: launch sessions, the pga_transactions ledger / idempotency record, the
 * round's casino_bets row, and the one wallet move the other casino providers never need (a
 * rollback that takes back a paid win, which may leave the balance negative: guide §4.3).
 */

export { PGA_PROVIDER_KEY }

type Executor = typeof db

export type PgaWallet = 'cash' | 'bonus' | 'referralBonus' | 'referralBalance'
/** One wallet movement of a callback, signed: a stake is negative, a win positive. */
export interface PgaMove {
  wallet: PgaWallet
  /** Signed, in minor units (paise). */
  cents: number
  /** Signed: the whitelabel credit an instant-OTP bonus profit used (+) or gave back (-). */
  whitelabelCreditCents?: number
  /**
   * A profit pass-through of a profit-only round (referral bonus, instant-OTP bonus). A rollback
   * does not reverse it move by move: the round's profit is re-trued from its new totals.
   */
  profit?: boolean
}

/**
 * Transaction-scoped advisory lock (released at COMMIT / ROLLBACK). A callback takes its own txId
 * first, then (a rollback) the reversed txId, then the round, always in that order and always
 * before any wallet row lock.
 */
export async function lockPgaKey(executor: Executor, key: string): Promise<void> {
  await executor.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`pga:${key}`}, 0))`)
}

/* ── sessions ── */

export type PgaSessionRow = typeof pgaSessions.$inferSelect

export async function createPgaSession(
  values: { tenant: string; userId: number; launchRef: string; walletType: string; gameId: number; gameCode: string },
  executor: Executor = db
): Promise<void> {
  await executor.insert(pgaSessions).values(values)
}

export async function attachPgaSessionId(launchRef: string, sessionId: string, executor: Executor = db): Promise<void> {
  await executor.update(pgaSessions).set({ sessionId }).where(eq(pgaSessions.launchRef, launchRef))
}

/**
 * The launch a callback belongs to: by PGA's sessionId; else (PGA calls /balance while our /launch
 * is still waiting for its answer, before we know the sessionId) the player's latest launch of the
 * same game, so a game left open in another tab keeps its own wallet; else their latest launch.
 */
export async function findPgaSession(
  userId: number,
  sessionId: string | null | undefined,
  gameCode: string | null | undefined,
  executor: Executor = db
): Promise<PgaSessionRow | null> {
  if (sessionId) {
    const [row] = await executor
      .select()
      .from(pgaSessions)
      .where(and(eq(pgaSessions.sessionId, sessionId), eq(pgaSessions.userId, userId)))
      .orderBy(desc(pgaSessions.createdAt), desc(pgaSessions.id))
      .limit(1)
    if (row) return row
  }
  if (gameCode) {
    const [row] = await executor
      .select()
      .from(pgaSessions)
      .where(and(eq(pgaSessions.userId, userId), eq(pgaSessions.gameCode, gameCode)))
      .orderBy(desc(pgaSessions.createdAt), desc(pgaSessions.id))
      .limit(1)
    if (row) return row
  }
  const [latest] = await executor
    .select()
    .from(pgaSessions)
    .where(eq(pgaSessions.userId, userId))
    .orderBy(desc(pgaSessions.createdAt), desc(pgaSessions.id))
    .limit(1)
  return latest ?? null
}

/* ── ledger / idempotency ── */

export type PgaTransactionRow = typeof pgaTransactions.$inferSelect
export type PgaTransactionInsert = typeof pgaTransactions.$inferInsert

export async function findPgaTransaction(
  executor: Executor,
  operation: 'transaction' | 'rollback',
  txId: string
): Promise<PgaTransactionRow | null> {
  const [row] = await executor
    .select()
    .from(pgaTransactions)
    .where(and(eq(pgaTransactions.operation, operation), eq(pgaTransactions.txId, txId)))
    .limit(1)
  return row ?? null
}

/** Insert under the caller's txId lock; the UNIQUE (operation, tx_id) index is the backstop. */
export async function insertPgaTransaction(executor: Executor, values: PgaTransactionInsert): Promise<void> {
  await executor.insert(pgaTransactions).values(values)
}

/** Mark a /transaction reversed. The conditional WHERE keeps a second rollback from claiming it. */
export async function markPgaRolledBack(executor: Executor, txId: string, rollbackTxId: string): Promise<boolean> {
  const rows = await executor
    .update(pgaTransactions)
    .set({ rolledBackBy: rollbackTxId })
    .where(and(eq(pgaTransactions.operation, 'transaction'), eq(pgaTransactions.txId, txId), isNull(pgaTransactions.rolledBackBy)))
    .returning({ id: pgaTransactions.id })
  return rows.length > 0
}

/* ── the round's casino_bets row ── */

/**
 * One casino_bets row per (player, PGA round), PGA's own unit (§3.5: a round is one row, updated in
 * place). The row is found through the PGA provider, so another provider's bet with the same round
 * id is never touched.
 */
export async function findPgaRoundBet(executor: Executor, userId: number, roundId: string): Promise<CasinoBetRow | null> {
  const rows = await executor
    .select({ bet: casinoBets })
    .from(casinoBets)
    .innerJoin(casinoApiProviders, eq(casinoApiProviders.id, casinoBets.providerId))
    .where(and(eq(casinoBets.userId, userId), eq(casinoBets.gameRoundId, roundId), eq(casinoApiProviders.key, PGA_PROVIDER_KEY)))
    .orderBy(casinoBets.createdAt)
    .limit(1)
  return rows[0]?.bet ?? null
}

/** The round row a /transaction booked into (its receipt's casino_bet_id), for its rollback. */
export async function findPgaBetById(executor: Executor, userId: number, betId: string): Promise<CasinoBetRow | null> {
  const [row] = await executor
    .select()
    .from(casinoBets)
    .where(and(eq(casinoBets.id, betId), eq(casinoBets.userId, userId)))
    .limit(1)
  return row ?? null
}

export async function updatePgaRoundBet(
  executor: Executor,
  betId: string,
  set: Partial<typeof casinoBets.$inferInsert>
): Promise<void> {
  await executor.update(casinoBets).set({ ...set, updatedAt: new Date() }).where(eq(casinoBets.id, betId))
}

/* ── wallet ── */

const COLUMN: Record<PgaWallet, 'cash' | 'bonus' | 'referralBonus' | 'referralBalance'> = {
  cash: 'cash',
  bonus: 'bonus',
  referralBonus: 'referralBonus',
  referralBalance: 'referralBalance',
}

/**
 * Move one wallet column by a signed amount with NO balance floor: a rollback reverses exactly what
 * its transaction moved, and taking back a paid win must succeed even when the player has spent it
 * (guide §4.3, §9 case 13: "must return OK"; the balance may go negative). Locks the wallet row and
 * writes ledger_entries + wallet_ledger like the other casino wallet moves.
 */
export async function reversePgaWalletMove(
  executor: Executor,
  args: { userId: number; tenant: string; currency: string; wallet: PgaWallet; cents: number; meta: Record<string, unknown> }
): Promise<void> {
  if (!Number.isFinite(args.cents) || args.cents === 0) return
  const walletRow = await ensureWalletWithExecutor(executor, args.userId, args.tenant, args.currency)
  await executor.execute(sql`SELECT id FROM wallets WHERE id = ${walletRow.id} FOR UPDATE`)
  const [locked] = await executor.select().from(wallets).where(eq(wallets.id, walletRow.id))
  const wallet = locked ?? walletRow
  const column = COLUMN[args.wallet]
  const beforeCents = Math.round(Number(wallet[column] ?? 0) * 100)
  const afterCents = beforeCents + args.cents
  const before = beforeCents / 100
  const after = afterCents / 100
  await executor.update(wallets).set({ [column]: after.toFixed(2) }).where(eq(wallets.id, wallet.id))
  const direction = args.cents > 0 ? 'credit' : 'debit'
  const amount = Math.abs(args.cents) / 100
  const meta = { type: 'casino_rollback', ...args.meta }
  await executor.insert(ledgerEntries).values({
    tenant: args.tenant,
    walletId: wallet.id,
    type: direction,
    amount: amount.toFixed(2),
    balanceBefore: before.toFixed(2),
    balanceAfter: after.toFixed(2),
    meta,
  })
  await createWalletLedgerEntry(executor, {
    tenant: args.tenant,
    walletId: wallet.id,
    userId: args.userId,
    walletType: args.wallet,
    category: 'casino_rollback',
    direction,
    amount,
    balanceBefore: before,
    balanceAfter: after,
    description: direction === 'credit' ? 'Casino rollback' : 'Casino rollback (win reversed)',
    referenceType: 'casino_rollback',
    referenceId: typeof args.meta.transactionId === 'string' ? args.meta.transactionId : undefined,
    meta,
  })
}
