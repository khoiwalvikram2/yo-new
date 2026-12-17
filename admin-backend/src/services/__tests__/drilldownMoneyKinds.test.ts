/**
 * Deposit / withdrawal method split and "largest" lists for the details drawer, against gd_dev (read only).
 * Run: DATABASE_URL=... node --test --import tsx src/services/__tests__/drilldownMoneyKinds.test.ts
 */
import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const hasDb = Boolean(process.env.DATABASE_URL)
const dateFrom = '2026-12-06T00:00:00+05:30'
const dateTo = new Date().toISOString()

async function run(tenant: string, kind: string, arg?: string) {
  const { getDashboardDrilldown } = await import('../dashboardDrilldownService.js')
  const page = (offset: number) => getDashboardDrilldown({ tenant }, { kind, arg, dateFrom, dateTo, limit: 100, offset })
  const r = await page(0)
  while (r.rows.length < r.total) r.rows.push(...(await page(r.rows.length)).rows) // the list pages at 100
  const col = (key: string) => r.columns.findIndex((c) => c.key === key)
  return { r, amounts: r.rows.map((row) => Number(row.cells[col('amount')])) }
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

describe('drilldown money kinds', { skip: !hasDb }, () => {
  after(async () => {
    const { closeRedisEmitter } = await import('@src/realtime/redisPubsub.js')
    await closeRedisEmitter().catch(() => {})
  })

  for (const [methods, base] of [['deposit_methods', 'deposits'], ['withdrawal_methods', 'withdrawals']] as const) {
    it(`${methods} adds up to ${base} (direct) and ${base} largest is non-increasing`, async () => {
      const m = await run('demo-club', methods)
      const direct = await run('demo-club', base, 'direct')
      assert.ok(Math.abs(sum(m.amounts) - sum(direct.amounts)) < 0.01, `${sum(m.amounts)} != ${sum(direct.amounts)}`)
      assert.deepEqual(m.amounts, [...m.amounts].sort((a, b) => b - a))
      const largest = await run('demo-club', base, 'largest')
      assert.equal(largest.r.total, direct.r.total)
      assert.deepEqual(largest.amounts, [...largest.amounts].sort((a, b) => b - a))
    })

    it(`${methods} for an unknown tenant is empty`, async () => {
      assert.equal((await run('no-such-tenant', methods)).r.rows.length, 0)
    })
  }
})
