/**
 * The dashboard's Net Position card (owner 2026-12-18; design: docs/superpowers/specs/2026-12-18-dashboard-net-position-design.md):
 * the site's money from its start until now, line by line, down to one Net figure, in the house's view.
 *
 *   Net = Deposits − Withdrawals − Withdrawals in progress − Players' cash balance − Players' referral balance
 *         − Agent commission + Sharing agents P/L + Credit agents P/L + Direct credit players P/L
 *
 * Two lines are shown and never counted: the chips credit players hold (their wins and losses are already in the two
 * credit P/L lines) and the bonus released (bonus that reached cash is already inside Withdrawals and the cash
 * balance). The agent lines are the whole figure, settled and not yet settled, with the not-settled part beside it.
 *
 * One whitelabel's figures come from dashboardNetPositionReads.ts; "All whitelabels" adds every whitelabel's, in the
 * platform's currency, the way dashboardOperations does, and names any whitelabel it could not read.
 */
import { readEveryWhitelabel, type CoreDeps } from '@/services/dashboardCoreTotals.js'

export interface NetPositionAgentRow {
  agentId: string
  username: string
  /** The whole all-time figure, house view: commission is a cost (positive), SHARING / CREDIT signed. */
  total: number
  /** The part of `total` still waiting in the Settlement Center, same sign convention. */
  pending: number
}

/** One whitelabel's reads, in its own currency. */
export interface NetPositionPart {
  deposits: number
  withdrawals: number
  withdrawalsInProgress: number
  cashBalance: number
  referralBalance: number
  creditChips: number
  bonus: { cashBonus: number; otp: number; rollOver: number; other: number }
  commission: NetPositionAgentRow[]
  sharing: NetPositionAgentRow[]
  credit: NetPositionAgentRow[]
  directCreditPL: number
  /** Agents whose settlement read failed, as "name (Scheme)": left out of their line, named on the card. */
  unreadAgents: string[]
}

/** Query.dashboardNetPosition. */
export interface NetPosition {
  deposits: number
  withdrawals: number
  withdrawalsInProgress: number
  cashBalance: number
  referralBalance: number
  creditChips: number
  bonusReleased: number
  bonusCash: number
  bonusOtp: number
  bonusRollOver: number
  bonusOther: number
  agentCommission: number
  agentCommissionPending: number
  sharingPL: number
  sharingPending: number
  creditPL: number
  creditPending: number
  directCreditPL: number
  net: number
  commissionAgents: NetPositionAgentRow[]
  sharingAgents: NetPositionAgentRow[]
  creditAgents: NetPositionAgentRow[]
  leftOut: string[]
  /** Agents left out of their line because their read failed; core mode puts the whitelabel first. */
  unreadAgents: string[]
  asOf: string
}

export interface NetPositionDeps extends CoreDeps {
  part: (tenant: string, now: Date) => Promise<NetPositionPart>
}

const cents = (value: number) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  const r = Math.round(n * 100) / 100
  return r === 0 ? 0 : r
}

const sum = (rows: readonly NetPositionAgentRow[], key: 'total' | 'pending') => cents(rows.reduce((s, row) => s + (Number(row[key]) || 0), 0))

/** Rows with cent figures, the biggest first. */
const tidy = (rows: readonly NetPositionAgentRow[]) =>
  rows
    .map((row) => ({ ...row, total: cents(row.total), pending: cents(row.pending) }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.username.localeCompare(b.username))

/** The card's figures and Net from one part (one whitelabel's, or every whitelabel's added). */
export function buildNetPosition(part: NetPositionPart, now: Date, leftOut: string[] = []): NetPosition {
  const bonusCash = cents(part.bonus.cashBonus)
  const bonusOtp = cents(part.bonus.otp)
  const bonusRollOver = cents(part.bonus.rollOver)
  const bonusOther = cents(part.bonus.other)
  const figures = {
    deposits: cents(part.deposits),
    withdrawals: cents(part.withdrawals),
    withdrawalsInProgress: cents(part.withdrawalsInProgress),
    cashBalance: cents(part.cashBalance),
    referralBalance: cents(part.referralBalance),
    creditChips: cents(part.creditChips),
    bonusReleased: cents(bonusCash + bonusOtp + bonusRollOver + bonusOther),
    bonusCash,
    bonusOtp,
    bonusRollOver,
    bonusOther,
    agentCommission: sum(part.commission, 'total'),
    agentCommissionPending: sum(part.commission, 'pending'),
    sharingPL: sum(part.sharing, 'total'),
    sharingPending: sum(part.sharing, 'pending'),
    creditPL: sum(part.credit, 'total'),
    creditPending: sum(part.credit, 'pending'),
    directCreditPL: cents(part.directCreditPL),
  }
  const net = cents(
    figures.deposits - figures.withdrawals - figures.withdrawalsInProgress - figures.cashBalance - figures.referralBalance
      - figures.agentCommission + figures.sharingPL + figures.creditPL + figures.directCreditPL,
  )
  return {
    ...figures,
    net,
    commissionAgents: tidy(part.commission),
    sharingAgents: tidy(part.sharing),
    creditAgents: tidy(part.credit),
    leftOut,
    unreadAgents: [...(part.unreadAgents ?? [])],
    asOf: now.toISOString(),
  }
}

const EMPTY_PART = (): NetPositionPart => ({
  deposits: 0, withdrawals: 0, withdrawalsInProgress: 0, cashBalance: 0, referralBalance: 0, creditChips: 0,
  bonus: { cashBonus: 0, otp: 0, rollOver: 0, other: 0 }, commission: [], sharing: [], credit: [], directCreditPL: 0,
  unreadAgents: [],
})

const MONEY: ReadonlyArray<'deposits' | 'withdrawals' | 'withdrawalsInProgress' | 'cashBalance' | 'referralBalance' | 'creditChips' | 'directCreditPL'> =
  ['deposits', 'withdrawals', 'withdrawalsInProgress', 'cashBalance', 'referralBalance', 'creditChips', 'directCreditPL']

/**
 * `into` plus `part` with every amount multiplied by `factor` (a whitelabel's money in the platform's currency);
 * an unread agent is named with its whitelabel.
 */
function addPart(into: NetPositionPart, part: NetPositionPart, factor: number, whitelabel: string): NetPositionPart {
  const rows = (list: NetPositionAgentRow[]) => list.map((row) => ({ ...row, total: row.total * factor, pending: row.pending * factor }))
  const out: NetPositionPart = { ...into, bonus: { ...into.bonus } }
  for (const key of MONEY) out[key] = into[key] + (Number(part[key]) || 0) * factor
  for (const key of ['cashBonus', 'otp', 'rollOver', 'other'] as const) out.bonus[key] = into.bonus[key] + (Number(part.bonus[key]) || 0) * factor
  out.commission = [...into.commission, ...rows(part.commission)]
  out.sharing = [...into.sharing, ...rows(part.sharing)]
  out.credit = [...into.credit, ...rows(part.credit)]
  out.unreadAgents = [...into.unreadAgents, ...(part.unreadAgents ?? []).map((name) => `${whitelabel}: ${name}`)]
  return out
}

/** The card for one whitelabel (`tenant`), or for every whitelabel added up (`tenant` undefined, director core mode). */
export async function getNetPosition(
  scope: { tenant: string | undefined },
  now: Date = new Date(),
  deps: NetPositionDeps = netPositionReaders,
): Promise<NetPosition> {
  if (scope.tenant === '') throw new Error('dashboardNetPosition: an empty tenant is not a valid scope')
  if (scope.tenant !== undefined) return buildNetPosition(await deps.part(scope.tenant, now), now)
  const read = await readEveryWhitelabel(deps, (tenant) => deps.part(tenant, now))
  const total = read.parts.reduce((acc, { whitelabel, value, factor }) => addPart(acc, value, factor, whitelabel.name), EMPTY_PART())
  return buildNetPosition(total, now, read.leftOut)
}

/**
 * `read` kept per tenant for `ttlMs`: callers inside that time (every admin with the dashboard open, a poll) share
 * one read, a read in flight included. A failed read is not kept, so the next caller reads again.
 */
export function memoizeByTenant<T>(
  read: (tenant: string, now: Date) => Promise<T>,
  ttlMs: number,
  clock: () => number = Date.now,
): (tenant: string, now: Date) => Promise<T> {
  const kept = new Map<string, { at: number; value: Promise<T> }>()
  return (tenant, now) => {
    const hit = kept.get(tenant)
    if (hit && clock() - hit.at < ttlMs) return hit.value
    const value = read(tenant, now)
    kept.set(tenant, { at: clock(), value })
    value.catch(() => { if (kept.get(tenant)?.value === value) kept.delete(tenant) })
    return value
  }
}

/** The all-time reads scan every bet the site has had; a minute-old figure is good enough for an all-time card. */
const NET_POSITION_TTL_MS = 60_000

const readPart = memoizeByTenant(
  async (tenant: string, now: Date) => (await import('@/services/dashboardNetPositionReads.js')).readNetPositionPart(tenant, now),
  NET_POSITION_TTL_MS,
)

/** The real reads; loaded on first use so the unit tests never open the database. */
export const netPositionReaders: NetPositionDeps = {
  whitelabels: async () => (await import('@/services/dashboardService.js')).coreDeps.whitelabels(),
  currency: async (tenant) => (await import('@/services/dashboardService.js')).coreDeps.currency(tenant),
  rate: async (code) => (await import('@/services/dashboardService.js')).coreDeps.rate(code),
  part: readPart,
}
