/**
 * Friendly errors for claiming a bonus (owner, 2026-12-12), through the real player resolvers on the isolated QA
 * database (tmp/domain-visibility-integration-fixtures.ts). Every test runs in a transaction that is rolled back.
 *
 * claimBonusCampaign and redeemBonusCode answered a failure with the error's own text, so a database failure inside
 * the award (awardBonus returns the driver's "Failed query: insert into ... params: ..." as its message) reached the
 * player. Now a known refusal keeps a clear message, and anything else shows "Could not claim this bonus. Please try
 * again." while the real error is logged on the server.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/userApp/bonusClaimErrors.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const { userAppMutationResolvers } = await import('./resolvers/mutations.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const GENERIC = 'Could not claim this bonus. Please try again.'
const M = userAppMutationResolvers as any
const ctxFor = (userId: number, tenant: string) => ({ auth: { userId, tenant, requestTenant: tenant } }) as any

async function claimable(tx: any, tenant: string, over: Record<string, unknown> = {}) {
  const [row] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'claim errors', domain: 'casino', type: 'direct_amount', status: 'active', currency: 'INR', codeMode: 'claim',
    distributionType: 'roll_over', amountType: 'fixed', amount: '50', wagering: '2', rulesJson: {}, ...over,
  }).returning()
  return row
}

/** Captures console.error while `run` runs. */
async function capturingErrors<T>(run: () => Promise<T>): Promise<{ out: T; logged: string }> {
  const lines: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => {
    lines.push(args.map((a) => (a instanceof Error ? `${a.message} ${String((a as any).cause?.message ?? '')}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
  }
  try {
    return { out: await run(), logged: lines.join('\n') }
  } finally {
    console.error = original
  }
}

test('claimBonusCampaign: a database failure inside the award shows the generic message and logs the real error', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    // 2,000,000 x 100 wagering does not fit bonus_awards.wagering_req (numeric 10,2): the insert fails in Postgres.
    const campaign = await claimable(tx, f.tenant, { amount: '2000000', wagering: '100' })
    routeDbToTransaction(mock, db, tx)
    const { out, logged } = await capturingErrors(() => M.claimBonusCampaign(null, { campaignId: String(campaign.id) }, ctxFor(player.id, f.tenant)))
    assert.equal(out.meta.code, 400)
    assert.equal(out.meta.message, GENERIC, `the player sees no SQL: ${out.meta.message}`)
    assert.match(logged, /insert into "bonus_awards"|numeric field overflow/i, `the real error is logged on the server: ${logged}`)
    // Nothing more runs on this transaction: the failed statement aborted it, and the rollback ends it.
  })
})

test('claimBonusCampaign: known refusals keep a clear message', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const once = await claimable(tx, f.tenant, { usagePerPlayer: 1 })
    routeDbToTransaction(mock, db, tx)
    const missing = await M.claimBonusCampaign(null, { campaignId: '999999999' }, ctxFor(player.id, f.tenant))
    assert.equal(missing.meta.message, 'Campaign not found or not claimable')
    const first = await M.claimBonusCampaign(null, { campaignId: String(once.id) }, ctxFor(player.id, f.tenant))
    assert.equal(first.meta.code, 200, first.meta.message)
    const again = await M.claimBonusCampaign(null, { campaignId: String(once.id) }, ctxFor(player.id, f.tenant))
    assert.equal(again.meta.message, 'You have reached the usage limit for this bonus')
  })
})

test('claimBonusCampaign: a refusal from the award itself is told in the player\'s words', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    // The campaign's player cap is reached: awardBonus answers 'Campaign player limit reached'.
    const capped = await claimable(tx, f.tenant, { numberOfPlayers: 1 })
    const other = await f.player('REGULAR')
    await tx.insert(t.bonusAwards).values({ userId: other.id, campaignId: capped.id, domain: 'casino', type: 'direct_amount', status: 'pending', amount: '50' })
    routeDbToTransaction(mock, db, tx)
    const out = await M.claimBonusCampaign(null, { campaignId: String(capped.id) }, ctxFor(player.id, f.tenant))
    assert.equal(out.meta.code, 400)
    assert.equal(out.meta.message, 'This bonus has reached its player limit')
  })
})

test('redeemBonusCode: a database failure shows the generic message; a wrong code keeps its message', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const campaign = await claimable(tx, f.tenant, { codeMode: 'code', amount: '2000000', wagering: '100' })
    const code = `QA${String(campaign.id)}${Date.now().toString(36)}`.toUpperCase()
    await tx.insert(t.bonusCodes).values({ campaignId: campaign.id, code, status: 'active' })
    routeDbToTransaction(mock, db, tx)
    const wrong = await M.redeemBonusCode(null, { code: 'NO-SUCH-CODE' }, ctxFor(player.id, f.tenant))
    assert.equal(wrong.meta.message, 'Invalid bonus code')
    const { out, logged } = await capturingErrors(() => M.redeemBonusCode(null, { code }, ctxFor(player.id, f.tenant)))
    assert.equal(out.meta.code, 400)
    assert.equal(out.meta.message, GENERIC, `the player sees no SQL: ${out.meta.message}`)
    assert.match(logged, /insert into "bonus_awards"|numeric field overflow/i, `the real error is logged: ${logged}`)
  })
})
