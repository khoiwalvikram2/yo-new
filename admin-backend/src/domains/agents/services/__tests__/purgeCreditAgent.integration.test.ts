/**
 * purgeCreditAgent (owner request 2026-12-13): hard-delete a CREDIT agent, its whole subtree (sub-agents and their
 * players) and their related rows, and give the chips its source handed it (net of withdrawals) back to that source:
 * the whitelabel pool for a root agent, the parent agent's chips otherwise.
 *
 * Runs on the isolated QA database (tmp/matka-test-database-2026-10-25.json) inside a transaction that is rolled back.
 * Run (from admin-backend):
 *   node --env-file-if-exists=.env --test --import tsx src/domains/agents/services/__tests__/purgeCreditAgent.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../../tmp/domain-visibility-integration-fixtures.js'

const guard = isolateDatabase()
const { db, pool } = await import('../../../../db/client.js')
const { purgeCreditAgent } = await import('../purgeCreditAgent.js')
const { sql } = await import('drizzle-orm')

test.before(() => guard(pool))
test.afterEach(() => mock.restoreAll())
test.after(async () => {
  const { closeRedisEmitter } = await import('../../../../realtime/redisPubsub.js').catch(() => ({ closeRedisEmitter: async () => {} }))
  await closeRedisEmitter().catch(() => {})
  await pool.end()
})

const rows = async (tx: any, q: any) => ((await tx.execute(q)) as any).rows as any[]

async function chipRow(tx: any, tenant: string, accountType: string, accountId: string, counterpartyType: string, counterpartyId: string, kind: string, amount: number) {
  await tx.execute(sql`INSERT INTO credit_chip_ledger (tenant_id, transfer_id, account_type, account_id, counterparty_type, counterparty_id, kind, amount, balance_before, balance_after)
    VALUES (${tenant}, ${randomUUID()}::uuid, ${accountType}::credit_entity_type, ${accountId}, ${counterpartyType}::credit_entity_type, ${counterpartyId}, ${kind}::chip_movement_kind, ${amount}, 0, 0)`)
}

async function seed(tx: any) {
  // WhitelabelCreditService reads the pool through the shared db handle: send it to this transaction.
  routeDbToTransaction(mock, db, tx)
  const f = await fixture(tx)
  await tx.update(t.whitelabels).set({ creditUsed: '50000', creditAvailable: '50000' }).where(eq(t.whitelabels.id, f.tenant))
  const R = await f.agent('CREDIT')
  const C = await f.agent('CREDIT', R)
  const X = await f.agent('CREDIT')
  const username = 'purgeqa' + randomUUID().slice(0, 8)
  await tx.insert(t.agentCredentials).values({ agentId: R.id, tenantId: f.tenant, username, passwordHash: 'x' })
  await tx.insert(t.agentCredentials).values({ agentId: C.id, tenantId: f.tenant, username: username + 'c', passwordHash: 'x' })
  await tx.update(t.agents).set({ chipBalance: '40000' }).where(eq(t.agents.id, R.id))
  const pR = await f.player('AGENT_CREDIT', R)
  const pC = await f.player('AGENT_CREDIT', C)
  const pX = await f.player('AGENT_CREDIT', X)
  // R got 30000 opening + 20000 deposit from the pool and gave 5000 back: the pool handed it 45000 net.
  for (const [kind, amount] of [['OPENING', 30000], ['DEPOSIT', 20000], ['WITHDRAW', -5000]] as const) {
    await chipRow(tx, f.tenant, 'agent', R.id, 'whitelabel', f.tenant, kind, amount)
    await chipRow(tx, f.tenant, 'whitelabel', f.tenant, 'agent', R.id, kind, -amount)
  }
  await chipRow(tx, f.tenant, 'agent', R.id, 'agent', C.id, 'DEPOSIT', -10000)
  await chipRow(tx, f.tenant, 'agent', C.id, 'agent', R.id, 'DEPOSIT', 10000)
  await chipRow(tx, f.tenant, 'player', String(pC.id), 'agent', C.id, 'DEPOSIT', 5000)
  await tx.insert(t.agentSettlements).values({ agentId: C.id, periodFrom: new Date(Date.now() - 3600_000), periodTo: new Date(), totalAmount: '0', currency: 'INR', status: 'POSTED' })
  return { f, R, C, X, pR, pC, pX, username }
}

test('deletes the CREDIT agent, its subtree and their rows, and returns the net chips to the pool', async () => {
  await rollback(db, async (tx) => {
    const s = await seed(tx)
    const report = await purgeCreditAgent(tx, { username: s.username.toUpperCase() })

    assert.equal(report.netReturned, 45000, 'the pool gave 45000 net')
    assert.equal(report.source, 'whitelabel pool')
    assert.deepEqual([...report.agentIds].sort(), [s.R.id, s.C.id].sort())
    assert.deepEqual([...report.playerIds].sort(), [s.pR.id, s.pC.id].sort())

    const agentsLeft = await rows(tx, sql`SELECT id FROM agents WHERE tenant_id = ${s.f.tenant}`)
    assert.deepEqual(agentsLeft.map((r) => r.id), [s.X.id], 'only the other root agent is left')
    const usersLeft = await rows(tx, sql`SELECT id FROM users WHERE tenant = ${s.f.tenant}`)
    assert.deepEqual(usersLeft.map((r) => r.id), [s.pX.id], 'only the other agent\'s player is left')
    const walletsLeft = await rows(tx, sql`SELECT user_id FROM wallets WHERE tenant = ${s.f.tenant}`)
    assert.deepEqual(walletsLeft.map((r) => r.user_id), [s.pX.id])
    const settlementsLeft = await rows(tx, sql`SELECT 1 FROM agent_settlements WHERE agent_id = ${s.C.id}`)
    assert.equal(settlementsLeft.length, 0)
    const credentialsLeft = await rows(tx, sql`SELECT 1 FROM agent_credentials WHERE agent_id IN (${s.R.id}, ${s.C.id})`)
    assert.equal(credentialsLeft.length, 0)

    const [wl] = await rows(tx, sql`SELECT credit_used::float8 AS used, credit_available::float8 AS available FROM whitelabels WHERE id = ${s.f.tenant}`)
    assert.equal(wl.used, 5000, 'credit_used drops by the 45000 returned')
    assert.equal(wl.available, 95000, 'credit_available rises by the 45000 returned')

    const subtreeChipRows = await rows(tx, sql`SELECT 1 FROM credit_chip_ledger WHERE tenant_id = ${s.f.tenant} AND account_type <> 'whitelabel'`)
    assert.equal(subtreeChipRows.length, 0, 'the deleted accounts\' chip statements are gone')
    const back = await rows(tx, sql`SELECT kind::text AS kind, amount::float8 AS amount, remark FROM credit_chip_ledger WHERE tenant_id = ${s.f.tenant} AND account_type = 'whitelabel' ORDER BY created_at DESC, amount DESC LIMIT 1`)
    assert.equal(back[0].kind, 'WITHDRAW')
    assert.equal(back[0].amount, 45000, 'the pool statement shows the chips coming back')
    assert.match(back[0].remark, new RegExp(s.username))
  })
})

test('a sub-agent: the net chips its parent handed it go back to the parent agent', async () => {
  await rollback(db, async (tx) => {
    const s = await seed(tx)
    const report = await purgeCreditAgent(tx, { username: s.username + 'c' })
    assert.equal(report.netReturned, 10000)
    assert.equal(report.source, 'parent agent')
    const [r] = await rows(tx, sql`SELECT chip_balance::float8 AS chips FROM agents WHERE id = ${s.R.id}`)
    assert.equal(r.chips, 50000, 'R had 40000 and gets the 10000 it gave C back')
    const left = await rows(tx, sql`SELECT id FROM users WHERE tenant = ${s.f.tenant} ORDER BY id`)
    assert.deepEqual(left.map((x) => x.id), [s.pR.id, s.pX.id].sort((a, b) => a - b))
  })
})

test('refuses an unknown username and a non-CREDIT agent', async () => {
  await rollback(db, async (tx) => {
    const s = await seed(tx)
    await assert.rejects(purgeCreditAgent(tx, { username: 'nobody-' + randomUUID() }), /No agent/)
    await tx.update(t.agents).set({ schemeType: 'SHARING' }).where(eq(t.agents.id, s.R.id))
    await assert.rejects(purgeCreditAgent(tx, { username: s.username }), /not a CREDIT agent/)
  })
})
