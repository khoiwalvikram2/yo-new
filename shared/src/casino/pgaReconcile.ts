import { pgaAmountToCents, pgaSignedAmountToCents } from './pgaApi.js'

/**
 * PGA reconciliation (guide §3.4 /transactions, §3.5 /rounds, §3.6 /reports/hourly, §3.10
 * /promotions; checklist §9 cases 19-21): compare PGA's records with ours. Pure functions over
 * rows already fetched, so they can be tested without PGA or a database; the fetching lives in
 * shared/scripts/reconcilePga.ts.
 *
 * What is compared:
 *  - every PGA funds item (one row per item: a debit-and-credit request is a BET row and a WIN row
 *    with the same txId) against our receipt for that txId: it exists, we answered OK, the amounts
 *    agree, and a rolled-back original is rolled back on our side too. Only COMPLETED and
 *    ROLLED_BACK rows are money (§3.4); a REJECTED or PRE_CANCELLED row must not be booked by us;
 *  - every receipt we answered OK for that moved money is listed by PGA (game money in
 *    /transactions, campaign money in /promotions);
 *  - each PGA round's valid bet / win against our casino_bets row (§6.2 basis on both sides);
 *  - PGA's hourly valid bet / win against the same sums from our receipts (§9 case 20).
 */

export type ReconcileLevel = 'error' | 'warning' | 'info'
export type ReconcileCheck = 'transactions' | 'promotions' | 'rounds' | 'hourly'

export interface ReconcileFinding {
  level: ReconcileLevel
  check: ReconcileCheck
  /** The txId, the round (playerId:roundId) or the hour the finding is about. */
  key: string
  message: string
}

export interface ReconcileWindow {
  from: Date
  to: Date
}

/** One of our pga_transactions receipts. */
export interface GwReceipt {
  operation: string
  txId: string
  code: string
  playerId: string
  debitCents: number | null
  creditCents: number | null
  refTxId: string | null
  rolledBackBy: string | null
  createdAt: Date
}

/** One of our PGA casino_bets rows (valid basis, from its metadata). */
export interface GwRound {
  userId: number
  roundId: string
  status: string
  validBetCents: number
  validWinCents: number
  createdAt: Date
}

export interface HourTotals {
  betCents: number
  winCents: number
}

type Row = Record<string, unknown>

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Split [from, to) into windows of at most `maxMinutes`, as §1.4 timestamps (ms, Z). */
export function splitWindows(from: Date, to: Date, maxMinutes = 30): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = []
  const step = maxMinutes * MINUTE
  for (let t = from.getTime(); t < to.getTime(); t += step) {
    out.push({ from: new Date(t).toISOString(), to: new Date(Math.min(t + step, to.getTime())).toISOString() })
  }
  return out
}

/** The UTC hour boundaries that cover [from, to) (§3.6 windows start and end on an hour). */
export function hourBounds(from: Date, to: Date): ReconcileWindow {
  const start = Math.floor(from.getTime() / HOUR) * HOUR
  const end = Math.ceil(to.getTime() / HOUR) * HOUR
  return { from: new Date(start), to: new Date(Math.max(end, start + HOUR)) }
}

/** Every hour start in [from, to), as §1.4 timestamps. */
export function hoursIn(window: ReconcileWindow): string[] {
  const out: string[] = []
  for (let t = window.from.getTime(); t < window.to.getTime(); t += HOUR) out.push(new Date(t).toISOString())
  return out
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null
}

function date(v: unknown): Date | null {
  if (typeof v !== 'string') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** A combined request is two PGA rows (BET and WIN): one status problem must be reported once. */
function unique(findings: ReconcileFinding[]): ReconcileFinding[] {
  const seen = new Set<string>()
  return findings.filter((f) => {
    const k = `${f.check}|${f.key}|${f.message}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

function inWindow(d: Date | null, w: ReconcileWindow): boolean {
  return !!d && d.getTime() >= w.from.getTime() && d.getTime() < w.to.getTime()
}

export function rupees(cents: number | null | undefined): string {
  if (cents == null) return '-'
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** What our rollback receipt moved, by our record: the reversed original's debit minus its credit. */
function expectedRollbackNet(rollback: GwReceipt, refTxId: string | null, gw: Map<string, GwReceipt>): number {
  const original = gw.get(`transaction:${refTxId ?? rollback.refTxId ?? ''}`)
  if (!original || original.code !== 'OK' || original.rolledBackBy !== rollback.txId) return 0
  return (original.debitCents ?? 0) - (original.creditCents ?? 0)
}

/**
 * §9 case 19 (and §3.10): PGA's funds items against our receipts, both ways.
 * `pgaRows` / `promoRows` may reach past the window (fetched with a margin, so a receipt we stamped a
 * moment after PGA's ingestion is not reported missing); only rows PGA ingested inside the window,
 * and only our receipts written inside it, are judged.
 */
export function reconcileTransactions(input: {
  window: ReconcileWindow
  pgaRows: Row[]
  promoRows: Row[]
  gw: GwReceipt[]
  /** False when PGA's /promotions could not be read: campaign money then cannot be told apart. */
  promotionsAvailable?: boolean
}): { findings: ReconcileFinding[]; pgaItems: number; gwReceipts: number } {
  const promotionsAvailable = input.promotionsAvailable !== false
  const findings: ReconcileFinding[] = []
  const gw = new Map<string, GwReceipt>()
  for (const r of input.gw) gw.set(`${r.operation}:${r.txId}`, r)
  const listed = new Set<string>()
  let pgaItems = 0

  const judgeStatus = (check: ReconcileCheck, key: string, status: string, label: string, mine: GwReceipt | undefined): boolean => {
    const booked = mine?.code === 'OK'
    switch (status) {
      case 'COMPLETED':
      case 'ROLLED_BACK':
        if (!booked) {
          findings.push({ level: 'error', check, key, message: `PGA ${status} ${label}; GW ${mine ? `answered ${mine.code}` : 'has no record of it'}` })
          return false
        }
        return true
      case 'REJECTED':
      case 'PRE_CANCELLED':
        if (booked) findings.push({ level: 'error', check, key, message: `PGA ${status} ${label}, but GW booked it` })
        return false
      case 'PENDING':
        findings.push({ level: 'info', check, key, message: `PGA still PENDING ${label}; GW ${booked ? 'booked it' : 'has not booked it'}` })
        return false
      case 'DELIVERY_FAILED':
        findings.push({ level: booked ? 'warning' : 'info', check, key, message: booked
          ? `PGA DELIVERY_FAILED ${label}, but GW booked it (PGA re-delivers the same txId; GW replays its answer)`
          : `PGA DELIVERY_FAILED ${label}; not booked by GW yet` })
        return false
      case 'MANUAL':
        findings.push({ level: 'warning', check, key, message: `PGA escalated ${label} to MANUAL handling; GW ${booked ? 'booked it' : 'has not booked it'}` })
        return false
      default:
        findings.push({ level: 'warning', check, key, message: `PGA status "${status}" for ${label} is not one this check knows` })
        return false
    }
  }

  // Game money: /transactions.
  for (const row of input.pgaRows) {
    const txId = text(row.txId)
    if (!txId) continue
    const type = (text(row.type) ?? '').toUpperCase()
    const operation = type === 'ROLLBACK' ? 'rollback' : 'transaction'
    listed.add(`${operation}:${txId}`)
    if (!inWindow(date(row.createdAt), input.window)) continue
    pgaItems++
    const mine = gw.get(`${operation}:${txId}`)
    const status = (text(row.status) ?? '').toUpperCase()
    // Named by operation, not by row type: the BET and WIN rows of one request are one finding.
    const label = `${operation} ${txId}`
    if (!judgeStatus('transactions', txId, status, label, mine) || !mine) continue

    if (operation === 'transaction' && status === 'ROLLED_BACK' && !mine.rolledBackBy) {
      findings.push({ level: 'error', check: 'transactions', key: txId, message: `PGA says transaction ${txId} was rolled back; GW has not rolled it back` })
    }
    if (operation === 'transaction' && status === 'COMPLETED' && mine.rolledBackBy) {
      findings.push({ level: 'error', check: 'transactions', key: txId, message: `GW rolled transaction ${txId} back (by ${mine.rolledBackBy}); PGA still has it COMPLETED` })
    }
    const amount = pgaSignedAmountToCents(row.amount)
    if (amount == null) continue
    if (type === 'BET' && amount !== (mine.debitCents ?? 0)) {
      findings.push({ level: 'error', check: 'transactions', key: txId, message: `BET amount: PGA ${rupees(amount)}, GW debit ${rupees(mine.debitCents)}` })
    } else if (type === 'WIN' && amount !== (mine.creditCents ?? 0)) {
      findings.push({ level: 'error', check: 'transactions', key: txId, message: `WIN amount: PGA ${rupees(amount)}, GW credit ${rupees(mine.creditCents)}` })
    } else if (type === 'ADJUSTMENT' && Math.abs(amount) !== (mine.debitCents ?? -1) && Math.abs(amount) !== (mine.creditCents ?? -1)) {
      findings.push({ level: 'error', check: 'transactions', key: txId, message: `ADJUSTMENT amount: PGA ${rupees(amount)}, GW debit ${rupees(mine.debitCents)} / credit ${rupees(mine.creditCents)}` })
    } else if (type === 'ROLLBACK') {
      const expected = expectedRollbackNet(mine, text(row.refTxId), gw)
      if (amount !== expected) {
        findings.push({ level: 'error', check: 'transactions', key: txId, message: `ROLLBACK net change: PGA ${rupees(amount)}, GW ${rupees(expected)} (refTxId ${text(row.refTxId) ?? mine.refTxId ?? '-'})` })
      }
    }
  }

  // Our debit / credit that PGA lists no item for (a request is one row per item).
  const itemTypes = new Map<string, Set<string>>()
  for (const row of input.pgaRows) {
    const txId = text(row.txId)
    if (!txId) continue
    const status = (text(row.status) ?? '').toUpperCase()
    if (status !== 'COMPLETED' && status !== 'ROLLED_BACK') continue
    const set = itemTypes.get(txId) ?? new Set<string>()
    set.add((text(row.type) ?? '').toUpperCase())
    itemTypes.set(txId, set)
  }
  for (const [txId, types] of itemTypes) {
    const mine = gw.get(`transaction:${txId}`)
    if (!mine || mine.code !== 'OK' || !inWindow(mine.createdAt, input.window)) continue
    if ((mine.debitCents ?? 0) > 0 && !types.has('BET') && !types.has('ADJUSTMENT')) {
      findings.push({ level: 'warning', check: 'transactions', key: txId, message: `GW booked a debit of ${rupees(mine.debitCents)}; PGA lists no BET item for it` })
    }
    if ((mine.creditCents ?? 0) > 0 && !types.has('WIN') && !types.has('ADJUSTMENT')) {
      findings.push({ level: 'warning', check: 'transactions', key: txId, message: `GW booked a credit of ${rupees(mine.creditCents)}; PGA lists no WIN item for it` })
    }
  }

  // Campaign money: /promotions (§3.10). A revoked award reads ROLLED_BACK there but is reversed by
  // a separate opposite-direction transaction, so our original stays booked.
  for (const row of input.promoRows) {
    const txId = text(row.txId)
    if (!txId) continue
    listed.add(`transaction:${txId}`)
    if (!inWindow(date(row.createdAt), input.window)) continue
    pgaItems++
    const mine = gw.get(`transaction:${txId}`)
    const status = (text(row.status) ?? '').toUpperCase()
    const direction = (text(row.direction) ?? '').toUpperCase()
    const label = `${direction || 'promotion'} ${txId}`
    if (!judgeStatus('promotions', txId, status, label, mine) || !mine) continue
    const amount = pgaAmountToCents(row.amount)
    if (amount == null) continue
    const ours = direction === 'DEBIT' ? mine.debitCents : mine.creditCents
    if (amount !== (ours ?? 0)) {
      findings.push({ level: 'error', check: 'promotions', key: txId, message: `${direction} amount: PGA ${rupees(amount)}, GW ${rupees(ours)}` })
    }
  }

  // The other way: what we booked that PGA does not list at all.
  let gwReceipts = 0
  for (const mine of input.gw) {
    if (!inWindow(mine.createdAt, input.window)) continue
    gwReceipts++
    if (mine.code !== 'OK' || listed.has(`${mine.operation}:${mine.txId}`)) continue
    if (mine.operation === 'rollback') {
      const reversed = input.gw.some((o) => o.operation === 'transaction' && o.rolledBackBy === mine.txId)
      findings.push({ level: reversed ? 'error' : 'info', check: 'transactions', key: mine.txId, message: reversed
        ? `GW reversed a transaction under rollback ${mine.txId}; PGA does not list that rollback`
        : `GW acknowledged rollback ${mine.txId} (nothing to reverse); PGA does not list it` })
      continue
    }
    const money = (mine.debitCents ?? 0) > 0 || (mine.creditCents ?? 0) > 0
    findings.push({ level: !money ? 'info' : promotionsAvailable ? 'error' : 'warning', check: 'transactions', key: mine.txId, message: !money
      ? `GW acknowledged ${mine.txId} (no money moved); PGA does not list it`
      : promotionsAvailable
        ? `GW booked ${mine.txId} (debit ${rupees(mine.debitCents)}, credit ${rupees(mine.creditCents)}); PGA lists it in neither /transactions nor /promotions`
        : `GW booked ${mine.txId} (debit ${rupees(mine.debitCents)}, credit ${rupees(mine.creditCents)}); PGA's /transactions does not list it (campaign money would be in /promotions, which could not be read)` })
  }
  return { findings: unique(findings), pgaItems, gwReceipts }
}

/** §9 case 21 / §3.5: each PGA round's valid bet and win against our bet row for it. */
export function reconcileRounds(input: {
  window: ReconcileWindow
  pgaRounds: Row[]
  gwRounds: GwRound[]
}): { findings: ReconcileFinding[]; pgaRounds: number; gwRounds: number } {
  const findings: ReconcileFinding[] = []
  const mineByKey = new Map<string, GwRound>()
  for (const r of input.gwRounds) mineByKey.set(`${r.userId}:${r.roundId}`, r)
  const listed = new Set<string>()
  let pgaRounds = 0
  for (const row of input.pgaRounds) {
    const playerId = text(row.playerId)
    const roundId = text(row.roundId)
    if (!playerId || !roundId) continue
    const key = `${playerId}:${roundId}`
    listed.add(key)
    if (!inWindow(date(row.createdAt), input.window)) continue
    pgaRounds++
    const bets = pgaSignedAmountToCents(row.bets) ?? 0
    const wins = pgaSignedAmountToCents(row.wins) ?? 0
    const mine = mineByKey.get(key)
    if (!mine) {
      const turnover = bets !== 0 || wins !== 0
      findings.push({ level: turnover ? 'warning' : 'info', check: 'rounds', key, message: turnover
        ? `PGA round (bets ${rupees(bets)}, wins ${rupees(wins)}) has no GW bet row (a game GW does not list pays to cash without one)`
        : 'PGA round with no turnover has no GW bet row' })
      continue
    }
    if (mine.validBetCents !== bets || mine.validWinCents !== wins) {
      findings.push({ level: 'error', check: 'rounds', key, message: `bets / wins: PGA ${rupees(bets)} / ${rupees(wins)}, GW ${rupees(mine.validBetCents)} / ${rupees(mine.validWinCents)}` })
    }
    const pgaStatus = (text(row.status) ?? '').toUpperCase()
    const open = mine.status === 'active'
    if ((pgaStatus === 'OPEN' && !open && mine.status !== 'void') || (pgaStatus === 'CLOSED' && open)) {
      findings.push({ level: 'warning', check: 'rounds', key, message: `status: PGA ${pgaStatus}, GW ${mine.status}` })
    }
  }
  let gwRounds = 0
  for (const mine of input.gwRounds) {
    if (!inWindow(mine.createdAt, input.window)) continue
    gwRounds++
    const key = `${mine.userId}:${mine.roundId}`
    if (!listed.has(key)) {
      findings.push({ level: 'warning', check: 'rounds', key, message: `GW bet row (${mine.status}, valid bet ${rupees(mine.validBetCents)}) is not in PGA /rounds` })
    }
  }
  return { findings, pgaRounds, gwRounds }
}

/**
 * §9 case 20: PGA's hourly valid bet / win (GGR = bet - win) against the same sums from our receipts.
 * The guide does not say which clock puts a transaction into an hour (ours uses its transactionTime),
 * so when the totals over the whole range agree, an hour that differs is a warning (a transaction
 * near the hour edge counted in the next hour), not an error.
 */
export function reconcileHourly(input: {
  hours: string[]
  pgaRows: Row[]
  gwHours: Map<string, HourTotals>
}): { findings: ReconcileFinding[]; table: Array<{ hour: string; pga: HourTotals; gw: HourTotals }>; totals: { pga: HourTotals; gw: HourTotals } } {
  const pga = new Map<string, HourTotals>()
  for (const row of input.pgaRows) {
    const d = date(row.hourUtc)
    if (!d) continue
    const hour = d.toISOString()
    const t = pga.get(hour) ?? { betCents: 0, winCents: 0 }
    t.betCents += pgaSignedAmountToCents(row.betAmount) ?? 0
    t.winCents += pgaSignedAmountToCents(row.winAmount) ?? 0
    pga.set(hour, t)
  }
  const table: Array<{ hour: string; pga: HourTotals; gw: HourTotals }> = []
  const totals = { pga: { betCents: 0, winCents: 0 }, gw: { betCents: 0, winCents: 0 } }
  for (const hour of input.hours) {
    const p = pga.get(hour) ?? { betCents: 0, winCents: 0 }
    const g = input.gwHours.get(hour) ?? { betCents: 0, winCents: 0 }
    table.push({ hour, pga: p, gw: g })
    totals.pga.betCents += p.betCents; totals.pga.winCents += p.winCents
    totals.gw.betCents += g.betCents; totals.gw.winCents += g.winCents
  }
  const totalsAgree = totals.pga.betCents === totals.gw.betCents && totals.pga.winCents === totals.gw.winCents
  const findings: ReconcileFinding[] = []
  for (const { hour, pga: p, gw: g } of table) {
    if (p.betCents === g.betCents && p.winCents === g.winCents) continue
    findings.push({
      level: totalsAgree ? 'warning' : 'error',
      check: 'hourly',
      key: hour,
      message: `valid bet / win: PGA ${rupees(p.betCents)} / ${rupees(p.winCents)} (GGR ${rupees(p.betCents - p.winCents)}), GW ${rupees(g.betCents)} / ${rupees(g.winCents)} (GGR ${rupees(g.betCents - g.winCents)})${totalsAgree ? '; the totals over the range agree' : ''}`,
    })
  }
  return { findings, table, totals }
}
