import { z } from 'zod'
import { pgaAmountToCents } from '@shared/casino/pgaApi.js'

/**
 * PGA wallet callback payloads (Operator API v1, guide §4).
 *
 * Objects are non-strict on purpose: §1.3 says unknown fields must be ignored (PGA adds fields
 * without notice), so unknown keys are dropped. Ids are bounded to the pga_transactions /
 * casino_bets column widths so an oversized id is refused up front (VALIDATION_ERROR) instead of
 * failing inside the database transaction. Amounts are decimal strings (§1.4), parsed to integer
 * minor units; a float or a third decimal digit is refused.
 */

const amountCents = z.unknown().transform((value, ctx) => {
  const cents = pgaAmountToCents(value)
  if (cents == null) {
    ctx.addIssue({ code: 'custom', message: 'amount must be a non-negative decimal string with at most 2 decimals' })
    return z.NEVER
  }
  return cents
})

// zod v4: a bare z.unknown().transform() key is REQUIRED; .optional() first lets PGA leave it out
// (and still runs the transform, so an absent field becomes null).
const loose = () => z.unknown().optional()

const optionalAmountCents = loose().transform((value, ctx) => {
  if (value === null || value === undefined) return null
  const cents = pgaAmountToCents(value)
  if (cents == null) {
    ctx.addIssue({ code: 'custom', message: 'amount must be a non-negative decimal string with at most 2 decimals' })
    return z.NEVER
  }
  return cents
})

const id = (max: number) => z.string().trim().min(1).max(max)
const optionalId = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null))
/** Free text we only store: kept, cut to the column width. */
const optionalText = (max: number) =>
  loose().transform((v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v).slice(0, max) : null))
const attempt = loose().transform((v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1_000_000 ? v : null))
/** §1.4 time; stored as a timestamp when it parses, otherwise dropped (it is informational). */
const time = loose().transform((v) => {
  if (typeof v !== 'string') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
})

const currency = z.string().trim().min(1).max(8)

const item = z.object({
  amount: amountCents,
  kind: optionalText(32),
})

/** POST /balance (§4.1). */
export const pgaBalanceSchema = z.object({
  playerId: id(64),
  currency: currency.nullish(),
  sessionId: optionalId(128),
  gameCode: optionalText(128),
  siteId: optionalId(64),
  traceId: optionalText(64),
  attempt,
})

/** POST /transaction (§4.2): the single funds endpoint, debit and/or credit items. */
export const pgaTransactionSchema = z.object({
  txId: id(64),
  traceId: optionalText(64),
  attempt,
  siteId: optionalId(64),
  sessionId: optionalId(128),
  playerId: id(64),
  providerId: optionalText(64),
  gameCode: optionalText(128),
  gameType: optionalText(32),
  /** Null for non-settlement money (tips, campaign payouts, adjustments). */
  roundId: optionalId(128),
  roundClosed: loose().transform((v) => v === true || v === 'true'),
  roundType: optionalText(16),
  currency,
  debit: item.nullish().transform((v) => v ?? null),
  credit: item.nullish().transform((v) => v ?? null),
  stats: z
    .object({ validBet: optionalAmountCents, validWin: optionalAmountCents })
    .nullish()
    .transform((v) => v ?? null),
  jackpotBet: optionalAmountCents,
  jackpotWin: optionalAmountCents,
  refTxId: optionalText(64),
  replayUrl: optionalText(2000),
  transactionTime: time,
})

/** POST /rollback (§4.3): reverse the whole /transaction named by refTxId; no amount is sent. */
export const pgaRollbackSchema = z.object({
  txId: id(64),
  refTxId: id(64),
  traceId: optionalText(64),
  attempt,
  siteId: optionalId(64),
  playerId: id(64),
  providerId: optionalText(64),
  currency: currency.nullish(),
  reason: optionalText(64),
  transactionTime: time,
})

export type PgaBalanceBody = z.infer<typeof pgaBalanceSchema>
export type PgaTransactionBody = z.infer<typeof pgaTransactionSchema>
export type PgaRollbackBody = z.infer<typeof pgaRollbackSchema>
