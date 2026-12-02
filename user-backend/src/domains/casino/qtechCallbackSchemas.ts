import { z } from 'zod'
import { casinoCallbackAmount } from './callbackAmount.js'

/**
 * QT Common Wallet callback payloads (manual v2.50, chapter 3).
 *
 * Objects are non-strict on purpose: QT may add fields at any time (the verifier's "future
 * compatibility" run sends extra ones), and unknown keys are simply dropped.
 * Ids are bounded to the casino_bets / receipt column widths so an oversized id is declined
 * instead of failing inside the transaction.
 */

const id = z.string().trim().min(1).max(128)

/** "true" / "false" as QT sends them (a string since v2.10); a boolean is tolerated. */
const completedFlag = z
  .union([z.string(), z.boolean()])
  .transform((value) => String(value).trim().toLowerCase())
  .pipe(z.enum(['true', 'false']))

export const qtechPlayerParamsSchema = z.object({
  playerId: z.string().trim().min(1).max(64),
})

/** gameId is documented as required; without it the session is still verified, minus the per-game rules. */
export const qtechVerifySessionQuerySchema = z.object({
  gameId: z.string().trim().max(128).optional(),
})

export const qtechBalanceQuerySchema = z.object({
  gameId: z.string().trim().max(128).optional(),
})

/** POST /qtech/transactions — a withdrawal (DEBIT) or a deposit (CREDIT). */
export const qtechTransactionSchema = z.object({
  txnType: z.enum(['DEBIT', 'CREDIT']),
  txnId: id,
  playerId: z.string().trim().min(1).max(64),
  roundId: id,
  amount: casinoCallbackAmount,
  currency: z.string().trim().min(1).max(16),
  gameId: z.string().trim().min(1).max(128),
  completed: completedFlag,
  /** On a deposit: the withdrawal (DEBIT) txnId it pays. */
  betId: id.optional(),
  bonusType: z.string().trim().min(1).max(64).optional(),
  bonusPromoCode: z.string().max(128).optional(),
  bonusBetAmount: casinoCallbackAmount.optional(),
  tableId: z.string().max(200).optional(),
  clientRoundId: z.string().max(128).optional(),
  device: z.string().max(32).optional(),
  clientType: z.string().max(32).optional(),
  category: z.string().max(200).optional(),
  created: z.string().max(64).optional(),
})

/** POST /qtech/transactions/rollback — betId is the original DEBIT txnId, txnId the rollback's own id. */
export const qtechRollbackSchema = z.object({
  betId: id,
  txnId: id,
  playerId: z.string().trim().min(1).max(64),
  roundId: id,
  amount: casinoCallbackAmount,
  currency: z.string().trim().min(1).max(16),
  gameId: z.string().trim().max(128).optional(),
  completed: completedFlag.optional(),
  created: z.string().max(64).optional(),
})

/** POST /qtech/bonus/rewards — a tournament / campaign payout with no bet behind it. */
export const qtechRewardsSchema = z.object({
  rewardType: z.string().trim().min(1).max(64),
  rewardTitle: z.string().trim().min(1).max(200),
  txnId: id,
  playerId: z.string().trim().min(1).max(64),
  amount: casinoCallbackAmount,
  currency: z.string().trim().min(1).max(16),
  created: z.string().max(64).optional(),
})

/** POST /qtech/bonus/status — informational only; logged, never acted on. */
export const qtechPromotionStatusSchema = z
  .object({
    bonusId: z.union([z.string(), z.number()]).optional(),
    playerId: z.union([z.string(), z.number()]).optional(),
    status: z.string().optional(),
  })
  .passthrough()

export type QtechTransactionBody = z.infer<typeof qtechTransactionSchema>
export type QtechRollbackBody = z.infer<typeof qtechRollbackSchema>
export type QtechRewardsBody = z.infer<typeof qtechRewardsSchema>
