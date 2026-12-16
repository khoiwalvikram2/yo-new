/**
 * dashboardPace against the database (dashboard rethink, Review Focus 4 and 5): a day's hours add up to its
 * dashboardTrendSeries point; without the money gate every money field is null and the counts stay; in
 * "All whitelabels" mode a whitelabel that cannot be read is named in leftOut and the rest are added, converted.
 * Reads demo-club on DATABASE_URL; writes nothing. The trend series is asked for a range that runs to today, so
 * its betting days come from the bets themselves (the reporting repos read daily snapshots for past-only ranges).
 *   DATABASE_URL=… node --test --import tsx src/services/__tests__/dashboardPace.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DateTime } from 'luxon'
import {
  getDashboardPace, paceReaders, PACE_COUNTS, PACE_MONEY, type PaceDeps, type PaceFigures, type PacePoint,
} from '../dashboardPaceService.js'
import { getDashboardTrendSeries } from '../dashboardService.js'

const TENANT = 'demo-club'
const IST = 'Asia/Kolkata'
const scope = { tenant: TENANT }
const withMoney = { money: true, modulesOff: [] }
let day: DateTime
const now = new Date()

const dayRange = (d: DateTime) => ({ dateFrom: d.startOf('day').toUTC().toISO()!, dateTo: d.endOf('day').toUTC().toISO()! })
const sum = (points: PacePoint[], key: keyof PaceFigures) => points.reduce((total, p) => total + Number(p[key] ?? 0), 0)
const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 0.01, `${what}: ${a} vs ${b}`)

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must be set')
  const { pool } = await import('@src/db/client.js')
  // The latest IST day before today with settled bets and money moved: the seeded activity.
  const { rows } = await pool.query(`
    SELECT to_char(b.created_at AT TIME ZONE '${IST}', 'YYYY-MM-DD') AS day
    FROM sports_bets b WHERE b.tenant = $1 AND b.status::text IN ('won', 'lost', 'settled')
      AND (b.created_at AT TIME ZONE '${IST}')::date < (now() AT TIME ZONE '${IST}')::date
      AND EXISTS (SELECT 1 FROM deposit_requests d WHERE d.tenant = $1 AND d.status::text = 'APPROVED'
        AND (COALESCE(d.reviewed_at, d.created_at) AT TIME ZONE '${IST}')::date = (b.created_at AT TIME ZONE '${IST}')::date)
    GROUP BY 1 ORDER BY 1 DESC LIMIT 1`, [TENANT])
  assert.ok(rows[0], 'demo-club has no seeded day with bets and deposits')
  day = DateTime.fromISO(rows[0].day, { zone: IST })
})

after(async () => {
  const { pool } = await import('@src/db/client.js')
  await pool.end().catch(() => {})
})

describe('dashboardPace adds up to the daily figures', () => {
  it('a day\'s hourly points add up to its dashboardTrendSeries point', async () => {
    const pace = await getDashboardPace(scope, { ...dayRange(day), bucket: 'HOUR' }, withMoney, now)
    assert.equal(pace.current.points.length, 24)
    const series = await getDashboardTrendSeries(TENANT, TENANT, { dateFrom: dayRange(day).dateFrom, dateTo: dayRange(DateTime.now().setZone(IST)).dateTo })
    const point = series.days.find((d) => d.date === day.toFormat('yyyy-MM-dd'))
    assert.ok(point, `no trend point for ${day.toISODate()}`)
    assert.ok(point.turnover > 0, 'the chosen day has turnover')
    for (const key of ['turnover', 'ggr', 'ngr', 'deposits', 'withdrawals', 'sportsGGR', 'casinoGGR', 'matkaGGR'] as const) {
      close(sum(pace.current.points, key), point[key], key)
      close(Number(pace.current.totals[key]), point[key], `${key} total`)
    }
  })

  it('by day, each point is that day\'s trend point', async () => {
    const from = day.minus({ days: 6 })
    const pace = await getDashboardPace(scope, { dateFrom: dayRange(from).dateFrom, dateTo: dayRange(day).dateTo, bucket: 'DAY' }, withMoney, now)
    assert.equal(pace.current.points.length, 7)
    assert.equal(pace.previous.points.length, 7)
    const series = await getDashboardTrendSeries(TENANT, TENANT, { dateFrom: dayRange(from).dateFrom, dateTo: dayRange(DateTime.now().setZone(IST)).dateTo })
    for (const p of pace.current.points) {
      const key = DateTime.fromISO(p.at, { zone: IST }).toFormat('yyyy-MM-dd')
      const trend = series.days.find((d) => d.date === key)
      for (const field of ['turnover', 'ggr', 'ngr', 'deposits', 'withdrawals'] as const) close(Number(p[field]), trend?.[field] ?? 0, `${key} ${field}`)
    }
  })

  it('counts distinct players over the window, not slot by slot, and the counts add up', async () => {
    const pace = await getDashboardPace(scope, { ...dayRange(day), bucket: 'HOUR' }, withMoney, now)
    const t = pace.current.totals
    assert.ok(t.activePlayers <= sum(pace.current.points, 'activePlayers'))
    assert.ok(t.returningPlayers <= t.activePlayers)
    for (const key of ['bets', 'depositCount', 'withdrawalCount', 'newPlayers', 'firstDeposits'] as const) {
      assert.equal(sum(pace.current.points, key), t[key], key)
    }
    // A past day: the whole previous day is "by now".
    for (const key of PACE_MONEY) close(Number(pace.previousSameTime[key]), Number(pace.previous.totals[key]), `same time ${key}`)
  })
})

describe('dashboardPace without the money gate', () => {
  it('nulls every money field and keeps the counts', async () => {
    const pace = await getDashboardPace(scope, { ...dayRange(day), bucket: 'HOUR' }, { money: false, modulesOff: [] }, now)
    assert.equal(pace.money, false)
    for (const p of [...pace.current.points, pace.current.totals, ...pace.previous.points, pace.previousSameTime]) {
      for (const key of PACE_MONEY) assert.equal(p[key], null, key)
      for (const key of PACE_COUNTS) assert.equal(typeof p[key], 'number', key)
    }
    for (const p of pace.current.products) {
      assert.equal(p.turnover, null)
      assert.equal(p.ggr, null)
      assert.equal(typeof p.players, 'number')
    }
    assert.ok(pace.current.totals.bets > 0)
  })

  it('leaves a switched-off product out of products and nulls its GGR', async () => {
    const pace = await getDashboardPace(scope, { ...dayRange(day), bucket: 'HOUR' }, { money: true, modulesOff: ['matka'] }, now)
    assert.deepEqual(pace.current.products.map((p) => p.product).sort(), ['casino', 'sports'])
    assert.equal(pace.current.totals.matkaGGR, null)
    assert.equal(typeof pace.current.totals.sportsGGR, 'number')
  })
})

describe('dashboardPace in All whitelabels mode', () => {
  it('names a whitelabel that cannot be read in leftOut and adds the rest', async () => {
    const deps: PaceDeps = {
      ...paceReaders,
      whitelabels: async () => [{ id: TENANT, name: 'Demo Club' }, { id: 'broken-wl', name: 'Broken WL' }],
      currency: async (tenant) => (tenant === 'broken-wl' ? 'INR' : paceReaders.currency(tenant)),
      read: async (tenant, range) => {
        if (tenant === 'broken-wl') throw new Error('Unavailable')
        return paceReaders.read(tenant, range)
      },
      warn: () => {},
    }
    const input = { ...dayRange(day), bucket: 'HOUR' as const }
    const core = await getDashboardPace({}, input, withMoney, now, deps)
    const own = await getDashboardPace(scope, input, withMoney, now)
    assert.deepEqual(core.leftOut, ['Broken WL'])
    assert.deepEqual(core.current.totals, own.current.totals)
    assert.deepEqual(core.current.points, own.current.points)
  })

  it('takes each whitelabel\'s money into the platform currency and adds counts as they are', async () => {
    const figures = (money: number, count: number): PaceFigures =>
      Object.fromEntries([...PACE_MONEY.map((k) => [k, money]), ...PACE_COUNTS.map((k) => [k, count])]) as PaceFigures
    const deps: PaceDeps = {
      ...paceReaders,
      whitelabels: async () => [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Bravo' }],
      currency: async (tenant) => (tenant === 'b' ? 'USD' : 'INR'),
      rate: async (code) => ({ INR: 80, USD: 1 } as Record<string, number>)[code],
      read: async (tenant, range) => ({
        slots: new Map([[range.from.toISOString(), figures(tenant === 'a' ? 100 : 2, 3)]]),
        totals: figures(tenant === 'a' ? 100 : 2, 3),
        products: { sports: { turnover: 1, ggr: 1, bets: 1, players: 1 }, casino: { turnover: 0, ggr: 0, bets: 0, players: 0 }, matka: { turnover: 0, ggr: 0, bets: 0, players: 0 } },
      }),
    }
    const pace = await getDashboardPace({}, { ...dayRange(day), bucket: 'HOUR' }, withMoney, now, deps)
    assert.equal(pace.current.totals.ngr, 100 + 2 * 80)
    assert.equal(pace.current.totals.bets, 6)
    assert.equal(pace.current.points[0].turnover, 100 + 2 * 80)
    assert.deepEqual(pace.current.products[0], { product: 'sports', turnover: 81, ggr: 81, bets: 2, players: 2 })
  })
})
