/**
 * The arithmetic of an admin resolving a QTech round that QT left open (owner 2026-12-14).
 *
 * Pure: no database. It books exactly what the player-site QTech wallet books when QT's completing
 * deposit or its rollback arrives (user-backend qtechCasinoService handleQtechCredit /
 * handleQtechRollback), so a round closed here reads the same in every report as one QT closed.
 *
 *  - Settle: the admin enters the round's TOTAL payout (QT's "Total payout"). Interim deposits QT
 *    already paid on the open round are in the wallet, so only the rest is credited. The payout is
 *    split across the round's open bets to the paisa; status is won when anything comes back.
 *  - Void: every open stake goes back. A round QT already paid part of cannot be voided (the
 *    player-site rollback refuses it too); it is settled instead.
 */

export { isAdminResolvedQtechBet } from '@shared/casino/qtechAdminResolve.js'

export interface OpenQtechBet {
  id: string
  stake: number
  /** Interim deposits QT already paid on this open bet (metadata.qtInterimPayout). */
  interimPaid: number
  walletType: string
  createdAt: Date
}

export interface QtechSettlePart {
  betId: string
  payout: number
  net: number
}

export type QtechSettlePlan =
  | {
      ok: true
      status: 'won' | 'lost'
      parts: QtechSettlePart[]
      totalStake: number
      interimPaid: number
      /** The round's total payout, as entered. */
      payout: number
      /** What goes into the wallet now: payout less what QT already paid. */
      credit: number
      /** The player's result for the round: payout less stake. */
      net: number
    }
  | { ok: false; reason: string }

export type QtechVoidPlan =
  | { ok: true; refunds: Array<{ betId: string; stake: number }>; refund: number }
  | { ok: false; reason: string }

/** The largest total payout the screen accepts, so a typo cannot credit a fortune. */
export const QTECH_MAX_ADMIN_PAYOUT = 10_000_000

const money = (n: number): number => Math.round(n * 100) / 100
const fmt = (n: number): string => n.toFixed(2)

/**
 * Split an amount across n bets so the parts add up to exactly the amount, worked in paise
 * (the player-site wallet's splitAmount, the same rule).
 */
export function splitAmount(total: number, n: number): number[] {
  if (n <= 0) return []
  const totalPaise = Math.round(total * 100)
  const sign = totalPaise < 0 ? -1 : 1
  const abs = Math.abs(totalPaise)
  const base = Math.floor(abs / n)
  let remainder = abs - base * n
  return Array.from({ length: n }, () => {
    const extra = remainder > 0 ? 1 : 0
    if (remainder > 0) remainder -= 1
    return (sign * (base + extra)) / 100
  })
}

/**
 * Why the round cannot be resolved now, or null. Checked before either action.
 * A round younger than `minAgeMinutes` (counted from its newest open bet) is left to QT.
 */
export function qtechResolveBlock(bets: OpenQtechBet[], now: Date, minAgeMinutes: number): string | null {
  if (bets.length === 0) return 'This round has no open bet in GW: it is already settled or voided.'
  const nonCash = bets.find((b) => b.walletType !== 'cash')
  if (nonCash) {
    return `This round was played from the ${nonCash.walletType === 'bonus' ? 'bonus' : 'referral bonus'} wallet. Bonus rounds pay through the bonus rules and cannot be resolved here.`
  }
  const newest = Math.max(...bets.map((b) => b.createdAt.getTime()))
  if (now.getTime() - newest < minAgeMinutes * 60_000) {
    return `Wait until the round is ${minAgeMinutes} minutes old: QT may still send its result.`
  }
  return null
}

export function planQtechSettle(bets: OpenQtechBet[], payoutInput: number): QtechSettlePlan {
  if (!Number.isFinite(payoutInput) || payoutInput < 0) return { ok: false, reason: 'Enter the round\'s total payout: 0 or more.' }
  if (payoutInput > QTECH_MAX_ADMIN_PAYOUT) return { ok: false, reason: `A payout above ${fmt(QTECH_MAX_ADMIN_PAYOUT)} is not accepted here.` }
  if (bets.length === 0) return { ok: false, reason: 'This round has no open bet in GW.' }
  const payout = money(payoutInput)
  const totalStake = money(bets.reduce((s, b) => s + b.stake, 0))
  const interimPaid = money(bets.reduce((s, b) => s + b.interimPaid, 0))
  if (payout < interimPaid) {
    return { ok: false, reason: `QT already paid ${fmt(interimPaid)} on this round. The total payout cannot be less than that.` }
  }
  const shares = splitAmount(payout, bets.length)
  const parts = bets.map((b, i) => ({ betId: b.id, payout: shares[i] ?? 0, net: money((shares[i] ?? 0) - b.stake) }))
  return {
    ok: true,
    status: payout > 0 ? 'won' : 'lost',
    parts,
    totalStake,
    interimPaid,
    payout,
    credit: money(payout - interimPaid),
    net: money(payout - totalStake),
  }
}

export function planQtechVoid(bets: OpenQtechBet[]): QtechVoidPlan {
  if (bets.length === 0) return { ok: false, reason: 'This round has no open bet in GW.' }
  if (bets.some((b) => b.interimPaid > 0)) {
    return { ok: false, reason: 'QT already paid part of this round, so it cannot be voided. Settle it with its total payout instead.' }
  }
  const refunds = bets.map((b) => ({ betId: b.id, stake: money(b.stake) }))
  return { ok: true, refunds, refund: money(refunds.reduce((s, r) => s + r.stake, 0)) }
}
