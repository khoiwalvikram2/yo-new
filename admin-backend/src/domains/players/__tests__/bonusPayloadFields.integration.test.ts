/**
 * PlayerBonusPayload.bonus carries every non-null PlayerBonus field (owner, 2026-12-12). grantPlayerBonus,
 * grantSpecialBonus and revokePlayerBonus built the card by hand and left out campaignId, domain, the first-deposit
 * flags or wageringWallet, so a client asking for one of them got "Cannot return null for non-nullable field" and no
 * bonus at all. Now each returns the stored card the way playerBonuses reads it.
 *
 * Executes the real schema (buildSchema(typeDefs)) with the real mutation resolvers on the isolated QA database
 * (tmp/domain-visibility-integration-fixtures.ts); every test runs in a transaction that is rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/players/__tests__/bonusPayloadFields.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { buildSchema, graphql } from 'graphql'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { typeDefs } = await import('../../../types/graphql.js')
const { playersMutationResolvers } = await import('../resolvers/mutations.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter(); await pool.end() })
test.afterEach(() => mock.restoreAll())

const schema = buildSchema(typeDefs)
const M = playersMutationResolvers as any
const admin = (tenant: string) => ({ tenant, whitelabel: { id: tenant }, user: { sub: '1', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }] })
/** The resolvers write audit rows without awaiting them: let those land on the test transaction first. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))
const rootValue = {
  grantPlayerBonus: (args: any, ctx: any) => M.grantPlayerBonus(undefined, args, ctx),
  grantSpecialBonus: (args: any, ctx: any) => M.grantSpecialBonus(undefined, args, ctx),
  revokePlayerBonus: (args: any, ctx: any) => M.revokePlayerBonus(undefined, args, ctx),
}
// Every PlayerBonus field but campaign (its own resolver, nullable).
const FIELDS = `id campaignId type name domain amount currency status distributionType grantedAt completedAt expiresAt triggerAmount
  wageringRequirement wageringCompleted wageringRemaining firstDepositRequired firstDepositUnlocked contributionRules wageringWallet`

async function run(source: string, variableValues: Record<string, unknown>, tenant: string) {
  const result = await graphql({ schema, source, rootValue, contextValue: admin(tenant), variableValues })
  assert.equal(result.errors, undefined, `no errors: ${JSON.stringify(result.errors?.map((e) => e.message))}`)
  return result.data as any
}

test('grantPlayerBonus returns the stored card with every non-null field', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    routeDbToTransaction(mock, db, tx)
    const data = await run(`mutation ($input: GrantBonusInput!) { grantPlayerBonus(input: $input) { success message bonus { ${FIELDS} } } }`,
      { input: { playerId: String(player.id), bonusType: 'manual', amount: 75, currency: 'INR' } }, f.tenant)
    await settle()
    mock.restoreAll()
    const bonus = data.grantPlayerBonus.bonus
    assert.equal(data.grantPlayerBonus.success, true)
    const [stored] = await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.userId, player.id))
    assert.equal(bonus.id, String(stored.id))
    assert.deepEqual(
      [bonus.campaignId, bonus.domain, bonus.amount, bonus.status, bonus.firstDepositRequired, bonus.firstDepositUnlocked, bonus.wageringWallet],
      [stored.campaignId, 'global', 75, 'active', false, false, 'bonus'],
    )
  })
})

test('grantSpecialBonus returns the stored card with every non-null field', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const [campaign] = await tx.insert(t.bonusCampaigns).values({
      tenant: f.tenant, name: 'special payload', domain: 'casino', type: 'special', status: 'active', currency: 'INR',
      distributionType: 'roll_over', wagering: '2', rulesJson: {},
    }).returning()
    routeDbToTransaction(mock, db, tx)
    const data = await run(`mutation ($input: GrantSpecialBonusInput!) { grantSpecialBonus(input: $input) { success bonus { ${FIELDS} } } }`,
      { input: { playerId: String(player.id), campaignId: String(campaign.id), amount: 40 } }, f.tenant)
    await settle()
    mock.restoreAll()
    const bonus = data.grantSpecialBonus.bonus
    assert.deepEqual(
      [bonus.campaignId, bonus.domain, bonus.amount, bonus.status, bonus.wageringRequirement, bonus.wageringWallet],
      [campaign.id, 'casino', 40, 'pending', 80, 'bonus'],
    )
  })
})

test('revokePlayerBonus returns the cancelled card with every non-null field, its own wagering wallet included', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const [campaign] = await tx.insert(t.bonusCampaigns).values({
      tenant: f.tenant, name: 'revoke payload', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR',
      distributionType: 'roll_over', wageringWallet: 'main', rulesJson: {},
    }).returning()
    const [award] = await tx.insert(t.bonusAwards).values({
      userId: player.id, campaignId: campaign.id, domain: 'casino', type: 'deposit', status: 'active', amount: '60',
      wageringReq: '600', currentWagering: '100', distributionType: 'roll_over', wageringWallet: 'main', triggerAmount: '300',
    }).returning()
    routeDbToTransaction(mock, db, tx)
    const data = await run(`mutation ($id: ID!) { revokePlayerBonus(bonusId: $id, reason: "qa") { success bonus { ${FIELDS} } } }`,
      { id: String(award.id) }, f.tenant)
    await settle()
    mock.restoreAll()
    const bonus = data.revokePlayerBonus.bonus
    assert.deepEqual(
      [bonus.id, bonus.campaignId, bonus.domain, bonus.amount, bonus.status, bonus.wageringRequirement, bonus.wageringCompleted, bonus.wageringWallet],
      [String(award.id), campaign.id, 'casino', 60, 'cancelled', 600, 100, 'main'],
    )
  })
})
