/**
 * The dashboard's Agent commission reads COMMISSION trees only — against the real database, READ ONLY
 * (every statement is a SELECT; with no suitable data the check skips).
 *
 *   - DAS-COMMISSION-SCHEME (2026-12-19): a whitelabel with a CREDIT or SHARING top-level agent made the
 *     commission read throw "Agent is not on commission scheme", so the Financial tab said "Commission
 *     could not be read" and "All whitelabels" left the whole whitelabel out (every figure 0). Schemes do
 *     not mix in a tree (an agent's parent has its scheme), so such a tree earns no commission: it adds 0.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardCommissionScheme.integration.test.ts
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'

const hasDb = Boolean(process.env.DATABASE_URL)

let db: any
/** A whitelabel with a top-level agent off the COMMISSION scheme, and its name. */
let tenant: string | null = null
let tenantName = ''

async function q(query: ReturnType<typeof sql>): Promise<any[]> {
  const r = await db.execute(query)
  return r?.rows ?? []
}

/** A year to date, so the period holds the tree's bets. */
const period = () => ({ dateFrom: new Date(Date.now() - 365 * 86_400_000).toISOString(), dateTo: new Date().toISOString() })

describe('dashboard Agent commission reads COMMISSION trees only', { skip: !hasDb }, () => {
  before(async () => {
    ;({ db } = await import('@src/db/client.js'))
    const rows = await q(sql`
      SELECT a.tenant_id AS tenant, COALESCE(w.name, a.tenant_id) AS name
      FROM agents a JOIN whitelabels w ON w.id = a.tenant_id
      WHERE a.parent_agent_id IS NULL AND a.scheme_type::text <> 'COMMISSION'
      ORDER BY a.created_at LIMIT 1`)
    tenant = rows[0]?.tenant ?? null
    tenantName = rows[0]?.name ?? ''
  })

  after(async () => {
    const { closeRedisEmitter } = await import('@src/realtime/redisPubsub.js')
    await closeRedisEmitter().catch(() => {})
  })

  it('a top-level agent off the COMMISSION scheme is no part of the commission, and nothing is unread', async (t) => {
    if (!tenant) return t.skip('no top-level CREDIT or SHARING agent in this database')
    const { computeWhitelabelGrossCommissionByRootAgent } = await import('../dashboardService.js')
    const { UnreadParts } = await import('../dashboardUnread.js')
    const unread = new UnreadParts(tenant, () => {})
    const { dateFrom, dateTo } = period()
    const parts = await computeWhitelabelGrossCommissionByRootAgent(tenant, new Date(dateFrom), new Date(dateTo), 'INR', unread)
    assert.deepEqual(unread.list(), [], 'Commission is read')
    const schemes = await q(sql`SELECT id::text AS id, scheme_type::text AS scheme FROM agents WHERE tenant_id = ${tenant}`)
    const schemeOf = new Map(schemes.map((r) => [r.id, r.scheme]))
    assert.ok(parts.every((p) => schemeOf.get(p.agentId) === 'COMMISSION'), 'only COMMISSION agents have a commission part')
  })

  it('the Financial figures read Commission, and "All whitelabels" keeps the whitelabel', async (t) => {
    if (!tenant) return t.skip('no top-level CREDIT or SHARING agent in this database')
    const { getDashboardKPIs } = await import('../dashboardService.js')
    const one = await getDashboardKPIs(tenant, tenant, period())
    assert.ok(!(one.unread ?? []).includes('Commission'), `unread: ${(one.unread ?? []).join(', ')}`)
    const all = await getDashboardKPIs(undefined, undefined, period())
    assert.ok(!(all.leftOut ?? []).includes(tenantName), `left out: ${(all.leftOut ?? []).join(', ')}`)
  })
})
