/**
 * The sports, casino and matka KPIs and trends for a past range that ends inside a day (the dashboard's
 * "yesterday until this time"). A day's snapshot holds the whole day, so these must read the part-day from the
 * bets and only whole days from the snapshots; a range of whole days reads exactly as before.
 *
 * Unit tests: the database is a stub that records each read's table and bound values and answers with fixed
 * rows (a snapshot day: stakes 1000, GGR 400, 10 bets; the settled bets: stakes 100, payouts 70, 2 bets).
 *   node --test --import tsx src/repos/reporting/__tests__/partialDayReads.test.ts
 */
import { after, afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { getTableName, type SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db, pool } from '@src/db/client.js'
import * as sports from '../sportsReportingRepo.js'
import * as casino from '../casinoReportingRepo.js'
import * as matka from '../matkaReportingRepo.js'

afterEach(() => mock.restoreAll())
after(async () => { await pool.end() })

const SNAPSHOTS = 'reporting_daily_snapshots'
const SNAPSHOT_DAY = { date: '2025-03-08', totalStakes: '1000', stakes: '1000', totalPayouts: '600', payouts: '600', grossGamingRevenue: '400', ggr: '400', netRevenue: '400', totalExposure: '0', betCount: '10', playerCount: '4', activePlayerCount: '4' }
const SETTLED_BETS = { date: '2025-03-10', totalStakes: '100', stakes: '100', totalPayouts: '70', payouts: '70', betCount: '2', playerCount: '1' }
const OPEN_BETS = { totalExposure: '0', total: '0' }

type Read = { table: string; values: unknown[] }

/** Stubs db.select/db.execute; every read is recorded with its table and bound values (dates as ISO text). */
function database(): Read[] {
  const reads: Read[] = []
  const dialect = new PgDialect()
  mock.method(db, 'execute', async () => ({ rows: [{ current: true }] }) as never) // the snapshots are current
  mock.method(db, 'select', () => {
    let table = ''
    let rows: unknown[] = []
    const chain = {
      from(t: Parameters<typeof getTableName>[0]) { table = getTableName(t); return chain },
      leftJoin() { return chain },
      innerJoin() { return chain },
      groupBy() { return chain },
      orderBy() { return chain },
      where(condition: SQL) {
        const values = dialect.sqlToQuery(condition).params.map((v) => (v instanceof Date ? v.toISOString() : v))
        reads.push({ table, values })
        rows = table === SNAPSHOTS ? [SNAPSHOT_DAY] : values.includes('won') ? [SETTLED_BETS] : [OPEN_BETS]
        return chain
      },
      then(resolve: (rows: unknown[]) => unknown, reject: (e: unknown) => unknown) { return Promise.resolve(rows).then(resolve, reject) },
    }
    return chain as never
  })
  return reads
}

const ist = (text: string) => new Date(`${text.replace(' ', 'T')}+05:30`).toISOString()
const snapshotReads = (reads: Read[]) => reads.filter((r) => r.table === SNAPSHOTS)
/** The reads of settled bets (revenue), not of open bets (exposure). */
const settledReads = (reads: Read[]) => reads.filter((r) => r.table !== SNAPSHOTS && r.values.includes('won'))
const filter = (dateFrom: string, dateTo: string) => ({ whitelabelId: 'wl-a', currency: 'INR', dateFrom: new Date(dateFrom), dateTo: new Date(dateTo) })

const DOMAINS = [
  ['sports', sports.getSportsKPIs, sports.getSportsTrends],
  ['casino', casino.getCasinoKPIs, casino.getCasinoTrends],
  ['matka', matka.getMatkaKPIs, matka.getMatkaTrends],
] as const

for (const [domain, kpis, trends] of DOMAINS) {
  describe(`${domain} KPIs and trends for a past range that ends inside a day`, () => {
    it('that day until 9 AM counts only the bets placed by 9 AM, and no snapshot', async () => {
      const reads = database()
      const k = await kpis(filter(ist('2025-03-10 00:00'), ist('2025-03-10 09:00')))
      assert.equal(snapshotReads(reads).length, 0, 'the day\'s snapshot holds the whole day')
      assert.equal(settledReads(reads).length, 1)
      assert.ok(settledReads(reads)[0].values.includes(ist('2025-03-10 00:00')))
      assert.ok(settledReads(reads)[0].values.includes(ist('2025-03-10 09:00')))
      assert.deepEqual([k.totalStakes, k.grossGamingRevenue, k.betCount], [100, 30, 2])
    })

    it('whole days come from the snapshots and the last morning from the bets, added together', async () => {
      const reads = database()
      const k = await kpis(filter(ist('2025-03-08 00:00'), ist('2025-03-10 09:00')))
      assert.deepEqual(snapshotReads(reads).map((r) => r.values.includes(ist('2025-03-08 00:00')) && r.values.includes(ist('2025-03-09 23:59:59.999'))), [true])
      assert.deepEqual(settledReads(reads).map((r) => r.values.includes(ist('2025-03-10 00:00')) && r.values.includes(ist('2025-03-10 09:00'))), [true])
      assert.deepEqual([k.totalStakes, k.totalPayouts, k.grossGamingRevenue, k.betCount], [1100, 670, 430, 12])
      assert.equal(k.holdPercentage, 430 / 1100)
    })

    it('the daily trend has the whole days from the snapshots and the morning from the bets', async () => {
      const reads = database()
      const points = await trends(filter(ist('2025-03-08 00:00'), ist('2025-03-10 09:00')))
      assert.deepEqual(points.map((p) => [p.date, p.ggr, p.betCount]), [['2025-03-08', 400, 10], ['2025-03-10', 30, 2]])
      assert.ok(snapshotReads(reads).every((r) => r.values.includes(ist('2025-03-09 23:59:59.999'))))
    })

    it('a range of whole days reads the snapshots exactly as before', async () => {
      const reads = database()
      const k = await kpis(filter(ist('2025-03-08 00:00'), ist('2025-03-10 23:59:59.999')))
      assert.equal(snapshotReads(reads).length, 1)
      assert.ok(snapshotReads(reads)[0].values.includes(ist('2025-03-08 00:00')))
      assert.ok(snapshotReads(reads)[0].values.includes(ist('2025-03-10 23:59:59.999')))
      assert.equal(settledReads(reads).length, 0)
      assert.deepEqual([k.totalStakes, k.grossGamingRevenue, k.betCount], [1000, 400, 10])
    })
  })
}
