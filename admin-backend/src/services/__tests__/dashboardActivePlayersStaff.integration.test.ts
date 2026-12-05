/**
 * Staff are not players in the daily active players either (dashboardTrends.activePlayers): the headline's
 * activePlayers already leaves out a wallet whose owner holds a role in its tenant, so the daily counts do too, for
 * one whitelabel and in "All whitelabels" mode.
 *
 * Against the real database (DATABASE_URL): the file builds its own whitelabel tenant with one player and one staff
 * account, each with a wallet line now, and in after() deletes every row of that tenant and nothing else.
 *
 * Run: node --test --import tsx src/services/__tests__/dashboardActivePlayersStaff.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'

const hasDb = Boolean(process.env.DATABASE_URL)
const SUFFIX = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const T = `dashactive-${SUFFIX}`

let db: any
let pgPool: any
let kpis: typeof import('../dashboardService.js')

/** A user of T with a wallet and one ledger line now; staff hold a role in T. */
async function withActivity(username: string, staff: boolean): Promise<void> {
  const user = await db.execute(sql`
    INSERT INTO users (tenant, name, username, password_hash, player_type, status)
    VALUES (${T}, ${username + ' name'}, ${username}, 'x', 'REGULAR', 'active') RETURNING id`)
  const id = Number(user.rows[0].id)
  if (staff) {
    const role = await db.execute(sql`INSERT INTO roles (tenant, name) VALUES (${T}, 'Finance Manager') RETURNING id`)
    await db.execute(sql`INSERT INTO user_roles (tenant, user_id, role_id) VALUES (${T}, ${id}, ${Number(role.rows[0].id)})`)
  }
  const wallet = await db.execute(sql`INSERT INTO wallets (tenant, user_id, currency) VALUES (${T}, ${id}, 'INR') RETURNING id`)
  await db.execute(sql`
    INSERT INTO ledger_entries (tenant, wallet_id, type, amount, meta)
    VALUES (${T}, ${Number(wallet.rows[0].id)}, 'credit', 10, '{"type":"test"}'::jsonb)`)
}

describe('dashboard trends: staff are not daily active players', { skip: !hasDb }, () => {
  before(async () => {
    ;({ db, pool: pgPool } = await import('@src/db/client.js'))
    kpis = await import('../dashboardService.js')
    await db.execute(sql`
      INSERT INTO whitelabels (id, name, domain, status, credit_limit, credit_used, credit_available)
      VALUES (${T}, 'Dashboard Active WL', ${T + '.test'}, 'active', 0, 0, 0)`)
    await withActivity(`daplayer${SUFFIX}`, false)
    await withActivity(`dastaff${SUFFIX}`, true)
  })

  after(async () => {
    if (db) {
      await db.execute(sql`DELETE FROM ledger_entries WHERE tenant = ${T}`)
      await db.execute(sql`DELETE FROM wallets WHERE tenant = ${T}`)
      await db.execute(sql`DELETE FROM user_roles WHERE tenant = ${T}`)
      await db.execute(sql`DELETE FROM roles WHERE tenant = ${T}`)
      await db.execute(sql`DELETE FROM users WHERE tenant = ${T}`)
      await db.execute(sql`DELETE FROM whitelabels WHERE id = ${T}`)
    }
    await pgPool?.end().catch(() => {})
  })

  const range = () => {
    const now = Date.now()
    return { dateFrom: new Date(now - 3_600_000).toISOString(), dateTo: new Date(now + 60_000).toISOString() }
  }
  const active = (days: Array<{ activePlayers: number }>) => days.reduce((sum, day) => sum + day.activePlayers, 0)

  it('for one whitelabel the day counts the player, not the staff account', async () => {
    const days = await kpis.getDashboardTrends(T, T, range())
    assert.equal(active(days), 1)
  })

  it('in All whitelabels mode too', async () => {
    const series = await kpis.getDashboardTrendSeries(undefined, undefined, range(), {
      ...kpis.dashboardTrendReaders,
      whitelabels: async () => [{ id: T, name: 'Dashboard Active WL' }],
    })
    assert.deepEqual(series.leftOut, [])
    assert.equal(active(series.days), 1)
  })

  it('agrees with the headline active players', async () => {
    const r = range()
    const k = await kpis.getDashboardReportKPIs(T, T, { dateFrom: new Date(r.dateFrom), dateTo: new Date(r.dateTo) }, new Set(['activePlayers']))
    assert.equal(k?.activePlayers, 1)
  })
})
