import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, isolateDatabase, rollback, routeDbToTransaction } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const { requireQtechAccess, resolveQtechPlayer } = await import('./qtechScope.js')
test.before(() => guard(pool))
test.after(async () => { await pool.end() })
test.afterEach(() => mock.restoreAll())

// Who may read QTech's record of a player (spec 2026-12-08), on the isolated QA database.
// Every test runs in one transaction that is rolled back.

const CASINO_BETS = [{ domain: 'casino.bets', actions: ['view'] }]
const admin = (tenant: string, permissions = CASINO_BETS) => ({ user: { sub: '1', type: 'admin' }, permissions, tenant })
const agentCtx = (tenant: string, agentId: string | undefined, domains = ['casino']) => ({
  user: { sub: '2', type: 'agent', agentId, agentAllowedDomains: domains },
  permissions: [{ domain: 'casino', actions: ['read'] }],
  tenant,
})

test('no session is refused before anything else', () => {
  assert.throws(() => requireQtechAccess({}), /Unauthorized/)
  assert.throws(() => requireQtechAccess({ permissions: CASINO_BETS }), /Unauthorized/)
})

test('an admin needs casino.bets:view; the flat casino:read grants it', () => {
  assert.throws(() => requireQtechAccess(admin('t', [])), /Forbidden/)
  assert.throws(() => requireQtechAccess(admin('t', [{ domain: 'players.bets', actions: ['view'] }])), /Forbidden/)
  assert.doesNotThrow(() => requireQtechAccess(admin('t')))
  assert.doesNotThrow(() => requireQtechAccess(admin('t', [{ domain: 'casino', actions: ['read'] }])))
})

test('an agent also needs casino among its allowed domains', () => {
  assert.doesNotThrow(() => requireQtechAccess(agentCtx('t', 'a1')))
  assert.throws(() => requireQtechAccess(agentCtx('t', 'a1', ['sports'])), /Forbidden/)
})

test("an admin reaches a player of its own whitelabel, and is told 'not found' for anyone else's", async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const mine = await fixture(tx)
    const other = await fixture(tx)
    const player = await mine.player()
    const stranger = await other.player()

    assert.deepEqual(await resolveQtechPlayer(admin(mine.tenant), String(player.id)), { userId: player.id, tenant: mine.tenant })
    await assert.rejects(resolveQtechPlayer(admin(mine.tenant), String(stranger.id)), /^Error: Player not found$/)
    await assert.rejects(resolveQtechPlayer(admin(other.tenant), String(player.id)), /^Error: Player not found$/)
    await assert.rejects(resolveQtechPlayer(admin(mine.tenant), '987654321'), /^Error: Player not found$/)
  })
})

test('a player id that is not a positive integer is refused without a lookup', async () => {
  for (const bad of ['abc', '', '0', '-5', '1.5', '12 OR 1=1', '99999999999', null, undefined]) {
    await assert.rejects(resolveQtechPlayer(admin('t'), bad), /Invalid player ID/, String(bad))
  }
})

test('an agent reaches the players of its own downline only', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const parent = await fx.agent()
    const child = await fx.agent('CREDIT', parent)
    const outsider = await fx.agent()
    const childPlayer = await fx.player('AGENT_CREDIT', child)
    const direct = await fx.player()

    const own = { userId: childPlayer.id, tenant: fx.tenant }
    assert.deepEqual(await resolveQtechPlayer(agentCtx(fx.tenant, child.id), String(childPlayer.id)), own)
    assert.deepEqual(await resolveQtechPlayer(agentCtx(fx.tenant, parent.id), String(childPlayer.id)), own, 'an upline agent')
    await assert.rejects(resolveQtechPlayer(agentCtx(fx.tenant, outsider.id), String(childPlayer.id)), /^Error: Player not found$/)
    await assert.rejects(resolveQtechPlayer(agentCtx(fx.tenant, child.id), String(direct.id)), /^Error: Player not found$/, "the whitelabel's own player")
    await assert.rejects(resolveQtechPlayer(agentCtx(fx.tenant, undefined), String(childPlayer.id)), /^Error: Player not found$/, 'an agent session with no agent id')
  })
})
