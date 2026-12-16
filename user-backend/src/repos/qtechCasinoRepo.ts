import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { casinoApiProviders, casinoBets, casinoCallbackIdempotency, userCasinoSessions } from '@shared/db/schema.js'
import type { CasinoBetRow } from './casinoBetsRepo.js'
import type { CasinoSessionRow } from './casinoSessionRepo.js'

/**
 * QTech-only reads and writes. casino_bets lookups in casinoBetsRepo are not provider-scoped
 * (GAP and GMAG rely on that), so every bet lookup here filters on the QTech provider row and the
 * shared helpers keep their behaviour.
 */

export const QTECH_PROVIDER_KEY = 'qtechcasino'

type Executor = typeof db

/**
 * Transaction-scoped advisory lock, GW's usual form (released at COMMIT / ROLLBACK). QTech
 * callbacks take a per-transaction-id key first and a per-round key second, always in that
 * order, before any wallet row lock.
 */
export async function lockQtechKey(executor: Executor, key: string): Promise<void> {
  await executor.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`qtech:${key}`}, 0))`)
}

/**
 * The launch session for a Wallet-Session token, expired or not. Callers decide whether expiry
 * matters: a new stake needs a live session, a settlement or a replay does not (manual 2.2).
 */
export async function getQtechSession(
  token: string,
  executor: Executor = db
): Promise<{ session: CasinoSessionRow; expired: boolean } | null> {
  const [row] = await executor
    .select()
    .from(userCasinoSessions)
    .where(and(eq(userCasinoSessions.providerKey, QTECH_PROVIDER_KEY), eq(userCasinoSessions.token, token)))
    .limit(1)
  if (!row) return null
  const expired = row.expiresAt != null && new Date(row.expiresAt).getTime() < Date.now()
  return { session: row, expired }
}

/**
 * Trace only (qtechCallbackRoutes, on a refused Wallet-Session): what a token names, whatever
 * provider minted it, so the log tells a token we never issued from one that expired, belongs to
 * another player or was minted for another provider.
 */
export async function describeCasinoSessionToken(
  token: string,
  executor: Executor = db
): Promise<{ found: false } | { found: true; provider: string; userId: number; tenant: string; expiresAt: string | null; expired: boolean }> {
  const [row] = await executor
    .select({
      providerKey: userCasinoSessions.providerKey,
      userId: userCasinoSessions.userId,
      tenant: userCasinoSessions.tenant,
      expiresAt: userCasinoSessions.expiresAt,
    })
    .from(userCasinoSessions)
    .where(eq(userCasinoSessions.token, token))
    .limit(1)
  if (!row) return { found: false }
  const expiresAt = row.expiresAt != null ? new Date(row.expiresAt) : null
  return {
    found: true,
    provider: row.providerKey,
    userId: row.userId,
    tenant: row.tenant,
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    expired: expiresAt != null && expiresAt.getTime() < Date.now(),
  }
}

const qtechBetColumns = { bet: casinoBets }

function qtechBetsQuery(executor: Executor) {
  return executor
    .select(qtechBetColumns)
    .from(casinoBets)
    .innerJoin(casinoApiProviders, eq(casinoApiProviders.id, casinoBets.providerId))
}

/** The QTech bet placed under this withdrawal txnId, any status. */
export async function findQtechBetByTransactionId(
  userId: number,
  transactionId: string,
  executor: Executor = db
): Promise<CasinoBetRow | null> {
  const rows = await qtechBetsQuery(executor)
    .where(and(
      eq(casinoBets.userId, userId),
      eq(casinoBets.transactionId, transactionId),
      eq(casinoApiProviders.key, QTECH_PROVIDER_KEY),
    ))
    .limit(1)
  return rows[0]?.bet ?? null
}

/** Every QTech bet of the round, any status, oldest first (a stable order for referenceId). */
export async function findQtechRoundBets(
  userId: number,
  roundId: string,
  executor: Executor = db
): Promise<CasinoBetRow[]> {
  const rows = await qtechBetsQuery(executor)
    .where(and(
      eq(casinoBets.userId, userId),
      eq(casinoBets.gameRoundId, roundId),
      eq(casinoApiProviders.key, QTECH_PROVIDER_KEY),
    ))
    .orderBy(asc(casinoBets.createdAt), asc(casinoBets.id))
  return rows.map((r) => r.bet)
}

/** Interim deposits banked on a still-open bet (metadata.qtInterimPayout). */
export function qtechInterimPayout(bet: Pick<CasinoBetRow, 'metadata'>): number {
  const meta = (bet.metadata ?? null) as Record<string, unknown> | null
  const n = Number(meta?.qtInterimPayout ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Bank an interim deposit (completed="false") against an open bet. The bet stays active and its
 * payout columns stay empty until the completing deposit settles the round with the cumulative
 * figure; the running total lives in metadata so nothing that reads payout on open bets changes.
 */
export async function addQtechInterimPayout(betId: string, amount: number, executor: Executor = db): Promise<boolean> {
  const add = amount.toFixed(2)
  const rows = await executor
    .update(casinoBets)
    .set({
      metadata: sql`jsonb_set(COALESCE(${casinoBets.metadata}, '{}'::jsonb), '{qtInterimPayout}', to_jsonb(round(COALESCE((${casinoBets.metadata}->>'qtInterimPayout')::numeric, 0) + ${add}::numeric, 2)))`,
      updatedAt: new Date(),
    })
    .where(and(eq(casinoBets.id, betId), eq(casinoBets.status, 'active')))
    .returning({ id: casinoBets.id })
  return rows.length > 0
}

/**
 * Void a bet for a rollback. Matches an open bet, or one its own withdrawal settled as lost
 * (completed="true"); the conditional WHERE keeps a repeat rollback from refunding twice.
 */
export async function voidQtechBet(
  betId: string,
  rollbackTransactionId: string,
  fromStatuses: Array<'active' | 'lost'>,
  executor: Executor = db
): Promise<boolean> {
  const rows = await executor
    .update(casinoBets)
    .set({ status: 'void', rollbackTransactionId, updatedAt: new Date(), excludeFromAdminRunning: false })
    .where(and(eq(casinoBets.id, betId), inArray(casinoBets.status, fromStatuses)))
    .returning({ id: casinoBets.id })
  return rows.length > 0
}

/**
 * Claim the once-only receipt for a money callback that has no other durable key (deposits of a
 * multi-deposit round, rewards). Inserted first, under the caller's transaction-id lock; the
 * UNIQUE (provider_key, operation, trans_id) index is the guard. On a replay the existing row is
 * returned so the caller can check it belongs to the same player.
 */
export async function claimQtechReceipt(
  executor: Executor,
  args: { tenant: string; operation: 'credit' | 'reward'; transId: string; userId: number; amount: number }
): Promise<{ claimed: true } | { claimed: false; userId: number | null }> {
  const inserted = await executor
    .insert(casinoCallbackIdempotency)
    .values({
      tenant: args.tenant,
      providerKey: QTECH_PROVIDER_KEY,
      operation: args.operation,
      transId: args.transId,
      userId: args.userId,
      amount: args.amount.toFixed(2),
    })
    .onConflictDoNothing()
    .returning({ id: casinoCallbackIdempotency.id })
  if (inserted.length > 0) return { claimed: true }
  const [existing] = await executor
    .select({ userId: casinoCallbackIdempotency.userId })
    .from(casinoCallbackIdempotency)
    .where(and(
      eq(casinoCallbackIdempotency.providerKey, QTECH_PROVIDER_KEY),
      eq(casinoCallbackIdempotency.operation, args.operation),
      eq(casinoCallbackIdempotency.transId, args.transId),
    ))
    .limit(1)
  return { claimed: false, userId: existing?.userId ?? null }
}
