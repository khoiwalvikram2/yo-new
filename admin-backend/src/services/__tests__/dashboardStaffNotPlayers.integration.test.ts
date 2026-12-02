/**
 * Staff accounts are not players on the dashboards (owner, 2026-11-19: "jo whitelabel hai o player me count nhi hoga or
 * na hi support admin player me count hoga"). Admin-panel accounts live in `users` too; a user holding ANY role in its
 * tenant is staff. The dashboards used to leave out only roles NAMED like '%admin%', so a support admin on a role such
 * as "SPORT BUILDER" or "Finance Manager" showed up in Total Players, Total Registered, Logged-in Players and the
 * "All players" drill-down.
 *
 * Against the real database (DATABASE_URL): the file builds its own whitelabel tenant with one player and three staff
 * accounts, and in after() deletes every row of that tenant and nothing else.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardStaffNotPlayers.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'

const hasDb = Boolean(process.env.DATABASE_URL)
const SUFFIX = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const T = `dashstaff-${SUFFIX}`

let db: any
let pgPool: any
let ops: typeof import('../dashboardOperationsService.js')
let kpis: typeof import('../dashboardService.js')
let drill: typeof import('../dashboardDrilldownService.js')
let playerId = 0

async function mkUser(username: string): Promise<number> {
  const r = await db.execute(sql`
    INSERT INTO users (tenant, name, username, password_hash, player_type, status, last_login_at)
    VALUES (${T}, ${username + ' name'}, ${username}, 'x', 'REGULAR', 'active', now())
    RETURNING id`)
  return Number(r.rows[0].id)
}

async function mkStaff(username: string, roleName: string, isWhitelabelAdmin = false): Promise<number> {
  const id = await mkUser(username)
  const role = await db.execute(sql`
    INSERT INTO roles (tenant, name, is_whitelabel_admin) VALUES (${T}, ${roleName}, ${isWhitelabelAdmin}) RETURNING id`)
  await db.execute(sql`INSERT INTO user_roles (tenant, user_id, role_id) VALUES (${T}, ${id}, ${Number(role.rows[0].id)})`)
  return id
}

describe('dashboards: staff accounts are not counted as players', { skip: !hasDb }, () => {
  before(async () => {
    ;({ db, pool: pgPool } = await import('@src/db/client.js'))
    ops = await import('../dashboardOperationsService.js')
    kpis = await import('../dashboardService.js')
    drill = await import('../dashboardDrilldownService.js')
    await db.execute(sql`
      INSERT INTO whitelabels (id, name, domain, status, credit_limit, credit_used, credit_available)
      VALUES (${T}, 'Dashboard Staff WL', ${T + '.test'}, 'active', 0, 0, 0)`)
    playerId = await mkUser(`dsplayer${SUFFIX}`)
    await mkStaff(`dswladmin${SUFFIX}`, 'Whitelabel Admin', true)
    await mkStaff(`dssport${SUFFIX}`, 'SPORT BUILDER')
    await mkStaff(`dsfinance${SUFFIX}`, 'Finance Manager')
  })

  after(async () => {
    if (db) {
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

  it('Player Overview counts the one player, not the Whitelabel Admin or the support admins', async () => {
    const r = range()
    const k = await kpis.getDashboardReportKPIs(T, T, { dateFrom: new Date(r.dateFrom), dateTo: new Date(r.dateTo) },
      new Set(['totalPlayers', 'newPlayers']))
    assert.equal(k?.totalPlayers, 1, 'Total Players')
    assert.equal(k?.newPlayers, 1, 'New Players')
  })

  it('Registrations and Player Activity count the one player', async () => {
    const o = await ops.getDashboardOperations({ tenant: T }, range())
    assert.equal(o.registeredToday, 1, 'Registered Today')
    assert.equal(o.loggedInPlayers, 1, 'Logged-in Players: the staff signed in too')
    assert.equal(o.onlineNow, 1, 'Online Now: the staff signed in too')
  })

  it('the All players drill-down lists the player only', async () => {
    const d = await drill.getDashboardDrilldown({ tenant: T }, { kind: 'players', ...range() })
    assert.equal(d.total, 1, 'All players total')
    assert.ok(d.rows.every((row) => row.playerId === playerId), 'only the player is listed')
  })
})
