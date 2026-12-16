/**
 * dashboardWhitelabels: the Super Admin's "All whitelabels" list on the new Overview (dashboard rethink, 2026-12-16).
 * One row per whitelabel: NGR, GGR and turnover for the period and NGR for the equal period before it (dashboardPace's
 * readPaceRange, so the figures match the pace charts), distinct players who bet, and withdrawal requests waiting now.
 * Each whitelabel is read on its own through readEveryWhitelabel (dashboardCoreTotals): its money is taken into the
 * platform's currency, and one that cannot be read or converted is left out of the rows and named in leftOut.
 */
import { sql } from 'drizzle-orm'
import { db } from '@/db/client.js'
import { coreDeps } from '@/services/dashboardService.js'
import { PLATFORM_TENANT, readEveryWhitelabel, scaled, type CoreDeps } from '@/services/dashboardCoreTotals.js'
import { istMidnight } from '@/services/dashboardOperationsService.js'
import { readPaceRange } from '@/services/dashboardPaceService.js'

const IST_TZ = 'Asia/Kolkata'

/** One whitelabel's figures, in its own currency. */
export interface WhitelabelFigures {
  ngr: number
  ggr: number
  turnover: number
  ngrPrevious: number
  activePlayers: number
  pendingWithdrawals: number
  pendingWithdrawalAmount: number
}
const MONEY = ['ngr', 'ggr', 'turnover', 'ngrPrevious', 'pendingWithdrawalAmount'] as const satisfies ReadonlyArray<keyof WhitelabelFigures>

export interface WhitelabelsWindow { from: Date; to: Date; previousFrom: Date }

export interface WhitelabelsDeps extends CoreDeps {
  read: (tenant: string, window: WhitelabelsWindow) => Promise<WhitelabelFigures>
}

export interface DashboardWhitelabelRow extends WhitelabelFigures { id: string; name: string; currency: string }
export interface DashboardWhitelabels { currency: string; rows: DashboardWhitelabelRow[]; leftOut: string[] }

const num = (value: unknown) => Number(value ?? 0) || 0

export async function readWhitelabelFigures(tenant: string, w: WhitelabelsWindow): Promise<WhitelabelFigures> {
  const [current, previous, pending] = await Promise.all([
    readPaceRange(tenant, { from: w.from, to: w.to, bucket: 'DAY', tz: IST_TZ }),
    readPaceRange(tenant, { from: w.previousFrom, to: new Date(w.from.getTime() - 1), bucket: 'DAY', tz: IST_TZ }),
    db.execute(sql`SELECT COUNT(*)::int AS n, COALESCE(SUM(w.amount), 0) AS amount FROM withdrawal_requests w
      WHERE w.tenant = ${tenant} AND w.status::text = 'PENDING'`),
  ])
  const waiting = (pending.rows[0] ?? {}) as Record<string, unknown>
  return {
    ngr: current.totals.ngr,
    ggr: current.totals.ggr,
    turnover: current.totals.turnover,
    ngrPrevious: previous.totals.ngr,
    activePlayers: current.totals.activePlayers,
    pendingWithdrawals: num(waiting.n),
    pendingWithdrawalAmount: num(waiting.amount),
  }
}

export const whitelabelsReaders: WhitelabelsDeps = { ...coreDeps, read: readWhitelabelFigures }

export async function getDashboardWhitelabels(
  range: { dateFrom?: string; dateTo?: string },
  now: Date = new Date(),
  deps: WhitelabelsDeps = whitelabelsReaders,
): Promise<DashboardWhitelabels> {
  const from = range.dateFrom && !isNaN(Date.parse(range.dateFrom)) ? new Date(range.dateFrom) : istMidnight(now)
  const to = range.dateTo && !isNaN(Date.parse(range.dateTo)) ? new Date(range.dateTo) : now
  const window = { from, to, previousFrom: new Date(from.getTime() - Math.max(0, to.getTime() - from.getTime())) }
  const [currency, read] = await Promise.all([
    deps.currency(PLATFORM_TENANT),
    readEveryWhitelabel(deps, async (tenant, own) => ({ own, figures: await deps.read(tenant, window) })),
  ])
  const rows = read.parts.map(({ whitelabel, value, factor }) => ({
    id: whitelabel.id,
    name: whitelabel.name,
    currency: value.own,
    ...scaled(value.figures, factor, MONEY),
  }))
  return { currency, rows: rows.sort((a, b) => b.ngr - a.ngr), leftOut: read.leftOut }
}
