/**
 * Usage Per Player defaults to Unlimited (owner 2026-12-14): a campaign with no usage_per_player has no per-player cap.
 * Through the real resolvers on the isolated QA database (tmp/domain-visibility-integration-fixtures.ts); every test
 * runs in a transaction that is rolled back.
 *
 *   - create without usagePerPlayer (the form's new default) stores null: unlimited;
 *   - update with usagePerPlayer / numberOfPlayers null (a limit cleared on the edit form) stores null, where it used
 *     to be refused ("Expected number, received null"), so a limit could never be taken off again.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/marketing/__tests__/bonusUsageUnlimited.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { marketingResolvers } = await import('../resolvers/index.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter(); await pool.end() })
test.afterEach(() => mock.restoreAll())

const admin = (tenant: string) => ({ tenant, whitelabel: { id: tenant }, user: { sub: '1', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }] })
const M = marketingResolvers.Mutation as any
const base = {
  name: 'Usage test', type: 'deposit', domain: 'global', status: 'draft', currency: 'INR', distributionType: 'instant_cash',
  amountType: 'percentage', percentage: 10, wagering: 0, depositConditionType: 'greater_than', depositConditionAmount: 100,
}
const stored = async (tx: any, id: number | string) =>
  (await tx.select({ usage: t.bonusCampaigns.usagePerPlayer, players: t.bonusCampaigns.numberOfPlayers }).from(t.bonusCampaigns).where(eq(t.bonusCampaigns.id, Number(id))))[0]

test('create without Usage Per Player stores no cap (Unlimited); a number is kept', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    routeDbToTransaction(mock, db, tx)
    const open = await M.createBonusCampaignV2(undefined, { input: { ...base } }, admin(f.tenant))
    assert.equal(open.success, true, open.message)
    assert.equal((await stored(tx, open.campaign.id)).usage, null)
    const capped = await M.createBonusCampaignV2(undefined, { input: { ...base, usagePerPlayer: 3 } }, admin(f.tenant))
    assert.equal((await stored(tx, capped.campaign.id)).usage, 3)
  })
})

test('a limit cleared on edit (null) is stored as no cap; omitted keeps it', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    routeDbToTransaction(mock, db, tx)
    const made = await M.createBonusCampaignV2(undefined, { input: { ...base, usagePerPlayer: 2, numberOfPlayers: 50 } }, admin(f.tenant))
    const id = String(made.campaign.id)
    const kept = await M.updateBonusCampaign(undefined, { input: { id, name: 'Renamed' } }, admin(f.tenant))
    assert.equal(kept.success, true, kept.message)
    assert.deepEqual(await stored(tx, id), { usage: 2, players: 50 })
    const cleared = await M.updateBonusCampaign(undefined, { input: { id, usagePerPlayer: null, numberOfPlayers: null } }, admin(f.tenant))
    assert.equal(cleared.success, true, cleared.message)
    assert.deepEqual(await stored(tx, id), { usage: null, players: null })
  })
})
