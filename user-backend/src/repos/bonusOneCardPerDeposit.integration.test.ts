/**
 * One bonus card per deposit (owner, 2026-12-12), against real Postgres.
 *
 * One deposit can give several pending cards (one per eligible deposit campaign, all with the same
 * bonus_awards.deposit_ref). Claiming one from the player app (activating it, instant cash included, or switching
 * to it) cancels the deposit's other pending cards in the same transaction; other deposits' cards and cards no
 * deposit created are untouched. Two activations of cards of one deposit at once give the player one card, never
 * both. A deposit one of whose cards was taken before this change (a legacy group) gives no second card.
 *
 * A campaign's usagePerPlayer counts only cards still in play: a cancelled or expired card no longer uses it up,
 * in the claim path and the available-campaigns list as in the deposit path.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts). Every test but the race
 * runs inside a transaction that is always rolled back; the race needs two real connections, so it commits its
 * own whitelabel and deletes everything it made at the end.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/bonusOneCardPerDeposit.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { inArray } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../db/client.js')
const { activateBonusAward, switchBonusAward, claimBonusCampaign, getAvailableBonusCampaigns, getBonusAwards } = await import('./userAppRepo.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const NOT_PENDING = 'Bonus not found or not in pending status'
const ALREADY_TAKEN = 'A bonus of this deposit was already taken'
const ALREADY_ACTIVE = 'You already have an active bonus. Please use switch bonus to change to a different bonus.'
const SIBLING_REMARK = 'Another bonus of the same deposit was chosen'

type CardOpts = { ref: string | null; status?: 'pending' | 'active' | 'completed' | 'cancelled' | 'expired'; distributionType?: 'roll_over' | 'instant_cash'; amount?: string; campaignId?: number }

async function campaign(tx: any, tenant: string, over: Record<string, unknown> = {}) {
  const [row] = await tx.insert(t.bonusCampaigns).values({ tenant, name: 'one card per deposit', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR', distributionType: 'roll_over', rulesJson: {}, ...over }).returning()
  return row
}
async function card(tx: any, tenant: string, userId: number, o: CardOpts) {
  const campaignId = o.campaignId ?? (await campaign(tx, tenant, { distributionType: o.distributionType ?? 'roll_over' })).id
  const [award] = await tx.insert(t.bonusAwards).values({
    userId, campaignId, domain: 'casino', type: 'deposit', status: o.status ?? 'pending', amount: o.amount ?? '100',
    // Wagering to do: a Roll Over card with none completes on activation (bonusActivationHygiene test).
    wageringReq: '500', currentWagering: '0', distributionType: o.distributionType ?? 'roll_over', triggerAmount: '1000', depositRef: o.ref,
  }).returning()
  return award
}
const awardRow = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const statuses = async (tx: any, ids: number[]) => Promise.all(ids.map(async (id) => (await awardRow(tx, id)).status))
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]

test('activating one card of a deposit cancels that deposit\'s other pending cards, and only those', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const [a1, a2, a3] = [await card(tx, f.tenant, player.id, { ref: 'dr:1' }), await card(tx, f.tenant, player.id, { ref: 'dr:1' }), await card(tx, f.tenant, player.id, { ref: 'dr:1' })]
    const otherDeposit = await card(tx, f.tenant, player.id, { ref: 'dr:2' })
    const noDeposit = await card(tx, f.tenant, player.id, { ref: null })
    routeDbToTransaction(mock, db, tx)
    const listed = await activateBonusAward(a2.id, player.id, f.tenant)
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [a1.id, a2.id, a3.id, otherDeposit.id, noDeposit.id]), ['cancelled', 'active', 'cancelled', 'pending', 'pending'])
    for (const id of [a1.id, a3.id]) {
      const row = await awardRow(tx, id)
      assert.equal(row.adminStatusUpdatedByRemark, SIBLING_REMARK)
      assert.ok(row.completedAt, 'a cancelled sibling carries when it was cancelled')
    }
    assert.equal(Number((await wallet(tx, player.id)).bonus), 100, 'one card\'s money, not three')
    // The player site groups the cards by deposit.
    const refs = new Map((listed as any[]).map((c) => [Number(c.id), c.depositRef]))
    assert.deepEqual([refs.get(a1.id), refs.get(otherDeposit.id), refs.get(noDeposit.id)], ['dr:1', 'dr:2', null])
  })
})

test('an instant cash card of a deposit cancels the deposit\'s other cards too', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const cash = await card(tx, f.tenant, player.id, { ref: 'wlp:3', distributionType: 'instant_cash' })
    const rollOver = await card(tx, f.tenant, player.id, { ref: 'wlp:3' })
    const cashBefore = Number((await wallet(tx, player.id)).cash)
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(cash.id, player.id, f.tenant)
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [cash.id, rollOver.id]), ['completed', 'cancelled'])
    assert.equal(Number((await wallet(tx, player.id)).cash), cashBefore + 100)
  })
})

test('switching to a card of a deposit cancels the active card and the new card\'s pending siblings', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const old = await card(tx, f.tenant, player.id, { ref: 'dr:9', status: 'active', amount: '500' })
    await tx.update(t.wallets).set({ bonus: '500' }).where(eq(t.wallets.userId, player.id))
    const next = await card(tx, f.tenant, player.id, { ref: 'dr:4' })
    const sibling = await card(tx, f.tenant, player.id, { ref: 'dr:4' })
    routeDbToTransaction(mock, db, tx)
    await switchBonusAward(next.id, player.id, f.tenant)
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [old.id, next.id, sibling.id]), ['cancelled', 'active', 'cancelled'])
    assert.equal((await awardRow(tx, sibling.id)).adminStatusUpdatedByRemark, SIBLING_REMARK)
    assert.equal(Number((await wallet(tx, player.id)).bonus), 100, 'the old bonus is forfeited, the new card credited')
  })
})

test('a deposit one of whose cards was taken before this change gives no second card', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const taken = await card(tx, f.tenant, player.id, { ref: 'legacy:1', status: 'completed' })
    const left = await card(tx, f.tenant, player.id, { ref: 'legacy:1' })
    routeDbToTransaction(mock, db, tx)
    await assert.rejects(activateBonusAward(left.id, player.id, f.tenant), { message: ALREADY_TAKEN })
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [taken.id, left.id]), ['completed', 'pending'])
    assert.equal(Number((await wallet(tx, player.id)).bonus), 0)
  })
})

test('a cancelled or expired card no longer uses up a claim campaign\'s usagePerPlayer', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const claimable = await campaign(tx, f.tenant, { type: 'direct_amount', codeMode: 'claim', amountType: 'fixed', amount: '50', usagePerPlayer: 1 })
    await card(tx, f.tenant, player.id, { ref: null, status: 'cancelled', campaignId: claimable.id })
    await card(tx, f.tenant, player.id, { ref: null, status: 'expired', campaignId: claimable.id })
    routeDbToTransaction(mock, db, tx)
    const listed = await getAvailableBonusCampaigns(player.id, f.tenant)
    assert.ok(listed.some((c: any) => Number(c.id) === claimable.id), 'the campaign is listed as available again')
    await claimBonusCampaign(claimable.id, player.id, f.tenant)
    // With the one live card it now has, the campaign is used up again.
    const after = await getAvailableBonusCampaigns(player.id, f.tenant)
    mock.restoreAll()
    assert.equal(after.some((c: any) => Number(c.id) === claimable.id), false, 'a live card still uses it up')
    const live = await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.campaignId, claimable.id))
    assert.deepEqual(live.map((r: any) => r.status).sort(), ['cancelled', 'expired', 'pending'])
  })
})

test('two activations of cards of one deposit at the same time give the player one card', async () => {
  // Committed rows: the two activations run on two connections, as two players' taps would.
  const f = await fixture(db)
  const madeCampaigns: number[] = []
  let userId: number | null = null
  try {
    const player = await f.player('REGULAR')
    userId = player.id
    const first = await card(db, f.tenant, player.id, { ref: 'dr:race' })
    const second = await card(db, f.tenant, player.id, { ref: 'dr:race' })
    madeCampaigns.push(first.campaignId, second.campaignId)
    // Warm the pool, so both activations start on open connections instead of one waiting for a connect.
    await Promise.all(Array.from({ length: 6 }, () => pool.query('SELECT 1')))

    const results = await Promise.allSettled([activateBonusAward(first.id, player.id, f.tenant), activateBonusAward(second.id, player.id, f.tenant)])
    const won = results.filter((r) => r.status === 'fulfilled')
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    assert.equal(won.length, 1, `exactly one activation succeeds: ${JSON.stringify(results.map((r) => r.status === 'rejected' ? String(r.reason?.message) : 'ok'))}`)
    assert.ok([NOT_PENDING, ALREADY_ACTIVE].includes(refused[0].reason?.message), `the other is refused: ${refused[0].reason?.message}`)
    const after = (await statuses(db, [first.id, second.id])).sort()
    assert.deepEqual(after, ['active', 'cancelled'], 'one card active, its sibling cancelled')
    assert.equal(Number((await wallet(db, player.id)).bonus), 100, 'one card\'s money')
  } finally {
    if (userId != null) {
      await db.delete(t.walletLedger).where(eq(t.walletLedger.userId, userId))
      await db.delete(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, f.tenant))
      await db.delete(t.bonusAwards).where(eq(t.bonusAwards.userId, userId))
      await db.delete(t.wallets).where(eq(t.wallets.userId, userId))
      await db.delete(t.users).where(eq(t.users.id, userId))
    }
    if (madeCampaigns.length) await db.delete(t.bonusCampaigns).where(inArray(t.bonusCampaigns.id, madeCampaigns))
    await db.delete(t.appConfigs).where(eq(t.appConfigs.whitelabelId, f.tenant))
    await db.delete(t.whitelabels).where(eq(t.whitelabels.id, f.tenant))
  }
})
