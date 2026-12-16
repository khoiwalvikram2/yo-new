/**
 * dashboardPace: the new Overview's figures hour by hour (Today) or day by day (7 / 30 days), for the period and the
 * equal period before it, plus the previous period "by now" (dashboard rethink, 2026-12-16). Slots and windows are
 * dashboardPaceSlots'.
 *
 * Definitions, so a day's hours add up to its dashboardTrendSeries point (dashboardPace.integration.test pins it):
 *   - bets come from allBets (dashboardTabsService). Turnover is the stake of settled bets as the product figures
 *     count it (`cash`: casino cash rounds, every sports and matka bet); GGR is `house_all` of settled bets (every
 *     wallet); NGR and each product's GGR are the cash-wallet part (`cash_wallet`), as splitDashboardGgr splits them;
 *   - bets = bets placed (open ones too); activePlayers = distinct players who placed one; returningPlayers = those of
 *     them registered before the window's start; newPlayers = players (isPlayer) created;
 *   - deposits / withdrawals and their counts: approved deposit requests / completed withdrawal requests by
 *     COALESCE(reviewed_at, created_at), plus the admin's manual ledger lines, as getDepositWithdrawalTrends reads
 *     them; firstDeposits = players whose first deposit line (request or manual) falls in the slot.
 * A window's totals count distinct players over the window, not slot by slot. Money is in the whitelabel's currency;
 * in "All whitelabels" mode each whitelabel is read on its own in IST slots, its money taken into the platform's
 * currency (dashboardCoreTotals) and its counts added (players belong to one whitelabel); a whitelabel that cannot be
 * read is left out and named in leftOut. Without the money gate every money field is null; a product switched off is
 * left out of `products` and its GGR fields are null.
 */
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/db/client.js'
import type { AdminModule } from '@shared/access/adminModules.js'
import { escapeIanaTimezoneForSql, settlementDateExpr } from '@/shared/reportingSql.js'
import { allBets } from '@/services/dashboardTabsService.js'
import { inTenant, isPlayer } from '@/services/dashboardOperationsService.js'
import { coreDeps, dashboardTrendReaders } from '@/services/dashboardService.js'
import { readEveryWhitelabel, type CoreDeps } from '@/services/dashboardCoreTotals.js'
import { paceWindows, type PaceBucket } from '@/services/dashboardPaceSlots.js'

const IST_TZ = 'Asia/Kolkata'
export const PACE_PRODUCTS = ['sports', 'casino', 'matka'] as const
type Product = (typeof PACE_PRODUCTS)[number]

export const PACE_MONEY = ['turnover', 'ggr', 'ngr', 'deposits', 'withdrawals', 'sportsGGR', 'casinoGGR', 'matkaGGR'] as const
export const PACE_COUNTS = ['depositCount', 'withdrawalCount', 'firstDeposits', 'newPlayers', 'bets', 'activePlayers', 'returningPlayers'] as const
export type PaceFigures = Record<(typeof PACE_MONEY)[number] | (typeof PACE_COUNTS)[number], number>
export interface PaceProductFigures { turnover: number; ggr: number; bets: number; players: number }

/** One tenant's figures for [from, to] (both inclusive): per slot (keyed by its ISO start), in all, and per product. */
export interface PaceRead {
  slots: Map<string, PaceFigures>
  totals: PaceFigures
  products: Record<Product, PaceProductFigures>
}

export interface PaceRange { from: Date; to: Date; bucket: PaceBucket; tz: string }

/** The reads behind dashboardPace; the tests stand in for some of them. */
export interface PaceDeps extends CoreDeps {
  timezone: (tenant: string) => Promise<string>
  read: (tenant: string, range: PaceRange) => Promise<PaceRead>
}

/** As answered: money null without the money gate (and a switched-off product's GGR null). */
export type PacePoint = { at: string } & Record<(typeof PACE_MONEY)[number], number | null> & Record<(typeof PACE_COUNTS)[number], number>
export interface PaceProduct { product: Product; turnover: number | null; ggr: number | null; bets: number; players: number }
export interface PaceWindow { from: string; to: string; points: PacePoint[]; totals: PacePoint; products: PaceProduct[] }
export interface DashboardPace {
  bucket: PaceBucket
  current: PaceWindow
  previous: PaceWindow
  previousSameTime: PacePoint
  money: boolean
  leftOut: string[]
}

const num = (value: unknown) => Number(value ?? 0) || 0
const blank = (): PaceFigures => Object.fromEntries([...PACE_MONEY, ...PACE_COUNTS].map((k) => [k, 0])) as PaceFigures
const noProduct = (): PaceProductFigures => ({ turnover: 0, ggr: 0, bets: 0, players: 0 })
const productsBlank = () => ({ sports: noProduct(), casino: noProduct(), matka: noProduct() })

async function rows(query: SQL): Promise<Record<string, unknown>[]> {
  return (await db.execute(query)).rows as Record<string, unknown>[]
}

/**
 * Money in and out, one row per line: approved deposit requests and completed withdrawal requests at the time they
 * settled, and the admin's manual ledger lines (a credit tied to a deposit request is that request's). The same lines
 * getDepositWithdrawalTrends adds day by day. `from` null: from the beginning.
 */
function moneyLines(tenant: string, from: Date | null, to: Date): SQL {
  const dAt = settlementDateExpr(sql`d.reviewed_at`, sql`d.created_at`)
  const wAt = settlementDateExpr(sql`w.reviewed_at`, sql`w.created_at`)
  const within = (at: SQL) => (from ? sql`${at} >= ${from} AND ${at} <= ${to}` : sql`${at} <= ${to}`)
  const manual = (dir: 'in' | 'out') => sql`
    SELECT ${dir} AS dir, le.created_at AS at, ABS(NULLIF(le.meta->>'originalAmount', '')::numeric) AS amount, lw.user_id
    FROM ledger_entries le LEFT JOIN wallets lw ON lw.id = le.wallet_id
    WHERE le.tenant = ${tenant} AND le.meta IS NOT NULL AND ${within(sql`le.created_at`)}
      AND ${dir === 'in'
        ? sql`le.type = 'credit' AND le.meta->>'type' IN ('deposit', 'admin_adjustment')
          AND (le.meta->>'depositRequestId' IS NULL OR le.meta->>'depositRequestId' = '')`
        : sql`le.type = 'debit' AND le.meta->>'type' IN ('withdrawal', 'admin_adjustment')`}`
  return sql`
    SELECT 'in' AS dir, ${dAt} AS at, d.amount::numeric AS amount, d.user_id FROM deposit_requests d
    WHERE d.tenant = ${tenant} AND d.status::text = 'APPROVED' AND ${within(dAt)}
    UNION ALL
    SELECT 'out', ${wAt}, w.amount::numeric, w.user_id FROM withdrawal_requests w
    WHERE w.tenant = ${tenant} AND w.status::text = 'COMPLETED' AND ${within(wAt)}
    UNION ALL ${manual('in')}
    UNION ALL ${manual('out')}`
}

/** One tenant's figures for a range: four reads, each grouped by slot with a grand total (GROUPING = 1). */
export async function readPaceRange(tenant: string, { from, to, bucket, tz }: PaceRange): Promise<PaceRead> {
  const zone = sql.raw(`'${escapeIanaTimezoneForSql(tz)}'`)
  const unit = sql.raw(bucket === 'HOUR' ? `'hour'` : `'day'`)
  const slot = (column: SQL) => sql`(date_trunc(${unit}, (${column}) AT TIME ZONE ${zone}) AT TIME ZONE ${zone})`
  const [bets, money, users, firsts] = await Promise.all([
    rows(sql`
      SELECT GROUPING(b.s)::int AS gs, GROUPING(b.product)::int AS gp, b.s, b.product,
        COALESCE(SUM(b.stake) FILTER (WHERE b.settled AND b.cash), 0) AS turnover,
        COALESCE(SUM(b.house_all) FILTER (WHERE b.settled), 0) AS ggr,
        COALESCE(SUM(b.house_all) FILTER (WHERE b.settled AND b.cash_wallet), 0) AS ngr,
        COUNT(*)::int AS bets, COUNT(DISTINCT b.user_id)::int AS players,
        COUNT(DISTINCT b.user_id) FILTER (WHERE u.created_at < ${from})::int AS returning
      FROM (SELECT x.*, ${slot(sql`x.created_at`)} AS s FROM (${allBets({ tenant }, from, to)}) x) b
      LEFT JOIN users u ON u.id = b.user_id
      GROUP BY GROUPING SETS ((b.s, b.product), (b.s), (b.product), ())`),
    rows(sql`
      SELECT GROUPING(m.s)::int AS gs, m.s,
        COALESCE(SUM(m.amount) FILTER (WHERE m.dir = 'in'), 0) AS deposits, COUNT(m.amount) FILTER (WHERE m.dir = 'in')::int AS deposit_count,
        COALESCE(SUM(m.amount) FILTER (WHERE m.dir = 'out'), 0) AS withdrawals, COUNT(m.amount) FILTER (WHERE m.dir = 'out')::int AS withdrawal_count
      FROM (SELECT l.*, ${slot(sql`l.at`)} AS s FROM (${moneyLines(tenant, from, to)}) l) m
      GROUP BY ROLLUP (m.s)`),
    rows(sql`
      SELECT GROUPING(n.s)::int AS gs, n.s, COUNT(*)::int AS n
      FROM (SELECT ${slot(sql`u.created_at`)} AS s FROM users u
        WHERE ${inTenant(sql`u.tenant`, tenant)} AND ${isPlayer(sql`u`)} AND u.created_at >= ${from} AND u.created_at <= ${to}) n
      GROUP BY ROLLUP (n.s)`),
    rows(sql`
      SELECT GROUPING(n.s)::int AS gs, n.s, COUNT(*)::int AS n
      FROM (SELECT ${slot(sql`f.first_at`)} AS s FROM (
        SELECT l.user_id, MIN(l.at) AS first_at FROM (${moneyLines(tenant, null, to)}) l
        WHERE l.dir = 'in' AND l.user_id IS NOT NULL AND l.amount IS NOT NULL GROUP BY l.user_id
      ) f WHERE f.first_at >= ${from}) n
      GROUP BY ROLLUP (n.s)`),
  ])

  const read: PaceRead = { slots: new Map(), totals: blank(), products: productsBlank() }
  const at = (r: Record<string, unknown>): PaceFigures => {
    if (num(r.gs) === 1) return read.totals
    const key = new Date(r.s as string).toISOString()
    if (!read.slots.has(key)) read.slots.set(key, blank())
    return read.slots.get(key)!
  }
  for (const r of bets) {
    const product = r.product as Product
    if (num(r.gp) === 0) {
      at(r)[`${product}GGR`] = num(r.ngr)
      if (num(r.gs) === 1) read.products[product] = { turnover: num(r.turnover), ggr: num(r.ngr), bets: num(r.bets), players: num(r.players) }
      continue
    }
    Object.assign(at(r), {
      turnover: num(r.turnover), ggr: num(r.ggr), ngr: num(r.ngr), bets: num(r.bets),
      activePlayers: num(r.players), returningPlayers: num(r.returning),
    })
  }
  for (const r of money) {
    Object.assign(at(r), {
      deposits: num(r.deposits), depositCount: num(r.deposit_count),
      withdrawals: num(r.withdrawals), withdrawalCount: num(r.withdrawal_count),
    })
  }
  for (const r of users) at(r).newPlayers = num(r.n)
  for (const r of firsts) at(r).firstDeposits = num(r.n)
  return read
}

/** The whitelabels, currencies, rates and time zones the trend series reads, and readPaceRange. */
export const paceReaders: PaceDeps = { ...coreDeps, timezone: dashboardTrendReaders.timezone, read: readPaceRange }

/** Several tenants' reads added: money times its factor, counts as they are. */
function addReads(parts: ReadonlyArray<{ value: PaceRead; factor: number }>): PaceRead {
  const sum: PaceRead = { slots: new Map(), totals: blank(), products: productsBlank() }
  const add = (into: PaceFigures, from: PaceFigures, factor: number) => {
    for (const k of PACE_MONEY) into[k] += from[k] * factor
    for (const k of PACE_COUNTS) into[k] += from[k]
  }
  for (const { value, factor } of parts) {
    value.slots.forEach((figures, key) => {
      if (!sum.slots.has(key)) sum.slots.set(key, blank())
      add(sum.slots.get(key)!, figures, factor)
    })
    add(sum.totals, value.totals, factor)
    for (const p of PACE_PRODUCTS) {
      const into = sum.products[p]
      const from = value.products[p]
      into.turnover += from.turnover * factor
      into.ggr += from.ggr * factor
      into.bets += from.bets
      into.players += from.players
    }
  }
  return sum
}

export interface PaceInput { dateFrom?: string; dateTo?: string; bucket: PaceBucket }
export interface PaceOptions { money: boolean; modulesOff: readonly AdminModule[] }

export async function getDashboardPace(
  scope: { tenant?: string },
  input: PaceInput,
  options: PaceOptions,
  now: Date = new Date(),
  deps: PaceDeps = paceReaders,
): Promise<DashboardPace> {
  if (scope.tenant === '') throw new Error('dashboardPace: an empty tenant is not a valid scope')
  const tz = scope.tenant === undefined ? IST_TZ : await deps.timezone(scope.tenant)
  const w = paceWindows(input, input.bucket, tz, now)
  const ranges = {
    current: { from: w.start, to: w.cut, bucket: input.bucket, tz },
    previous: { from: w.previousStart, to: new Date(w.start.getTime() - 1), bucket: input.bucket, tz },
    sameTime: { from: w.previousStart, to: w.sameTimeEnd, bucket: input.bucket, tz },
  }
  const readAll = async (tenant: string) => {
    const [current, previous, sameTime] = await Promise.all([
      deps.read(tenant, ranges.current), deps.read(tenant, ranges.previous), deps.read(tenant, ranges.sameTime),
    ])
    return { current, previous, sameTime }
  }

  let reads: Awaited<ReturnType<typeof readAll>>
  let leftOut: string[] = []
  if (scope.tenant !== undefined) {
    reads = await readAll(scope.tenant)
  } else {
    const core = await readEveryWhitelabel(deps, (tenant) => readAll(tenant))
    leftOut = core.leftOut
    const each = (key: 'current' | 'previous' | 'sameTime') => addReads(core.parts.map(({ value, factor }) => ({ value: value[key], factor })))
    reads = { current: each('current'), previous: each('previous'), sameTime: each('sameTime') }
  }

  const off = PACE_PRODUCTS.filter((p) => options.modulesOff.includes(p))
  const point = (at: string, figures: PaceFigures): PacePoint => {
    const out: PacePoint = { at, ...figures }
    if (!options.money) for (const k of PACE_MONEY) out[k] = null
    for (const p of off) out[`${p}GGR`] = null
    return out
  }
  const windowOf = (read: PaceRead, slots: string[], from: Date, to: Date): PaceWindow => ({
    from: from.toISOString(),
    to: to.toISOString(),
    points: slots.map((at) => point(at, read.slots.get(at) ?? blank())),
    totals: point(from.toISOString(), read.totals),
    products: PACE_PRODUCTS.filter((p) => !off.includes(p)).map((product) => {
      const p = read.products[product]
      return { product, ...p, turnover: options.money ? p.turnover : null, ggr: options.money ? p.ggr : null }
    }),
  })
  return {
    bucket: input.bucket,
    current: windowOf(reads.current, w.currentSlots, w.start, w.end),
    previous: windowOf(reads.previous, w.previousSlots, w.previousStart, w.start),
    previousSameTime: point(w.previousStart.toISOString(), reads.sameTime.totals),
    money: options.money,
    leftOut,
  }
}
