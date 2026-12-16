/**
 * Bonus activation hygiene (owner, 2026-12-12), against real Postgres, through the player app's repo functions.
 *
 * 1. Wagering 0 releases on activation ("Activate pe turant release"). Activating, or switching to, a Roll Over card
 *    with wagering_req 0 completes it at once: a 'bonus' card is credited and released per its release type, a 'main'
 *    card pays its amount into the main wallet. Cards already stuck (active, Roll Over, wagering 0) are completed and
 *    released by the expiry run, once, also when two runs race.
 * 2. One active bonus at a time, race-safe. Two activations of cards of different deposits at the same moment give
 *    the player one active card; two switches at once leave one active card. The claims lock the player's wallet row
 *    first (bonusActivationLock.ts). The races run on a warm pool, so both claims really start together.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts). Every test but the races
 * runs inside a transaction that is always rolled back; a race needs two real connections, so it commits its own
 * whitelabel and deletes everything it made at the end.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/bonusActivationHygiene.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { inArray } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../db/client.js')
const { activateBonusAward, switchBonusAward } = await import('./userAppRepo.js')
const { expireOverdueBonusAwards } = await import('@shared/services/bonusExpiry.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const ALREADY_ACTIVE = 'You already have an active bonus. Please use switch bonus to change to a different bonus.'

type CardOpts = {
  ref?: string | null
  status?: 'pending' | 'active' | 'completed' | 'cancelled' | 'expired'
  amount?: string
  wageringReq?: string
  wallet?: 'bonus' | 'main' | null
  releaseType?: 'bonus_amount_only' | 'total_bonus_wallet' | null
  distributionType?: 'roll_over' | 'instant_otp'
}

async function card(tx: any, tenant: string, userId: number, o: CardOpts = {}) {
  const distributionType = o.distributionType ?? 'roll_over'
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'activation hygiene', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR',
    distributionType, releaseType: o.releaseType ?? 'bonus_amount_only', wageringWallet: o.wallet ?? 'bonus', rulesJson: {},
  }).returning()
  const [award] = await tx.insert(t.bonusAwards).values({
    userId, campaignId: campaign.id, domain: 'casino', type: 'deposit', status: o.status ?? 'pending', amount: o.amount ?? '100',
    wageringReq: o.wageringReq ?? '0', currentWagering: '0', distributionType, releaseType: o.releaseType ?? 'bonus_amount_only',
    wageringWallet: o.wallet === undefined ? null : o.wallet, triggerAmount: '1000', depositRef: o.ref ?? null,
  }).returning()
  return award
}
const awardRow = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const statuses = async (tx: any, ids: number[]) => Promise.all(ids.map(async (id) => (await awardRow(tx, id)).status))
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const setBonus = (tx: any, userId: number, bonus: string) => tx.update(t.wallets).set({ bonus }).where(eq(t.wallets.userId, userId))
const ledgerTypes = async (tx: any, walletId: number) =>
  (await tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, walletId))).map((r: any) => r.meta?.type).sort()

// ---------------------------------------------------------------------------------------------------------------
// 1. Wagering 0 releases on activation
test('activating a Wagering 0 bonus card (Bonus Amount Only) completes it and pays the card amount to cash', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const zero = await card(tx, f.tenant, player.id, { amount: '100' })
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(zero.id, player.id, f.tenant)
    mock.restoreAll()
    const row = await awardRow(tx, zero.id)
    assert.equal(row.status, 'completed', 'completed at once, not left active')
    assert.ok(row.activatedAt && row.completedAt, 'activated and completed stamped')
    const after = await wallet(tx, player.id)
    assert.equal(Number(after.cash), Number(before.cash) + 100, 'the card amount is paid to cash')
    assert.equal(Number(after.bonus), 0, 'nothing left in the bonus wallet')
    assert.deepEqual(await ledgerTypes(tx, after.id), ['bonus', 'bonus_release'], 'credited to the bonus wallet, then released')
  })
})

test('activating a Wagering 0 bonus card (Total Bonus Wallet) releases the whole bonus wallet', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const zero = await card(tx, f.tenant, player.id, { amount: '100', releaseType: 'total_bonus_wallet' })
    await setBonus(tx, player.id, '30')
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(zero.id, player.id, f.tenant)
    mock.restoreAll()
    assert.equal((await awardRow(tx, zero.id)).status, 'completed')
    const after = await wallet(tx, player.id)
    assert.equal(Number(after.cash), Number(before.cash) + 130, 'the 30 already there and the card\'s 100')
    assert.equal(Number(after.bonus), 0)
  })
})

test('activating a Wagering 0 main card pays its amount into the main wallet, once; the bonus wallet is untouched', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const zero = await card(tx, f.tenant, player.id, { amount: '80', wallet: 'main' })
    await setBonus(tx, player.id, '25')
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(zero.id, player.id, f.tenant)
    mock.restoreAll()
    assert.equal((await awardRow(tx, zero.id)).status, 'completed')
    const after = await wallet(tx, player.id)
    assert.equal(Number(after.cash), Number(before.cash) + 80)
    assert.equal(Number(after.bonus), 25, 'the bonus wallet is not touched')
    assert.deepEqual(await ledgerTypes(tx, after.id), ['bonus_main_wallet_release'])
  })
})

test('a card with wagering to do, or one that is not Roll Over, is only activated', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const withWagering = await card(tx, f.tenant, player.id, { amount: '100', wageringReq: '500' })
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(withWagering.id, player.id, f.tenant)
    mock.restoreAll()
    assert.equal((await awardRow(tx, withWagering.id)).status, 'active')
    assert.equal(Number((await wallet(tx, player.id)).bonus), 100)

    const other = await f.player('REGULAR')
    const otp = await card(tx, f.tenant, other.id, { amount: '100', distributionType: 'instant_otp' })
    routeDbToTransaction(mock, db, tx)
    await activateBonusAward(otp.id, other.id, f.tenant)
    mock.restoreAll()
    assert.equal((await awardRow(tx, otp.id)).status, 'active', 'not Roll Over: not released by this rule')
  })
})

test('switching to a Wagering 0 card: the old card is forfeited as today, the new one completed and released', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const old = await card(tx, f.tenant, player.id, { status: 'active', amount: '300', wageringReq: '900' })
    await setBonus(tx, player.id, '300')
    const zero = await card(tx, f.tenant, player.id, { amount: '120' })
    const before = await wallet(tx, player.id)
    routeDbToTransaction(mock, db, tx)
    await switchBonusAward(zero.id, player.id, f.tenant)
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [old.id, zero.id]), ['cancelled', 'completed'])
    const after = await wallet(tx, player.id)
    assert.equal(Number(after.bonus), 0, 'the old card\'s 300 forfeited, the new card\'s 120 released')
    assert.equal(Number(after.cash), Number(before.cash) + 120)
  })
})

test('the expiry run releases cards already stuck at Wagering 0, whatever their expiry; a second run releases nothing', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const one = await f.player('REGULAR')
    const two = await f.player('REGULAR')
    const three = await f.player('REGULAR')
    const stuckBonus = await card(tx, f.tenant, one.id, { status: 'active', amount: '40' })
    await setBonus(tx, one.id, '40')
    const stuckMain = await card(tx, f.tenant, two.id, { status: 'active', amount: '60', wallet: 'main' })
    const withWagering = await card(tx, f.tenant, three.id, { status: 'active', amount: '50', wageringReq: '500' })
    await setBonus(tx, three.id, '50')
    const cash = async (id: number) => Number((await wallet(tx, id)).cash)
    const [c1, c2] = [await cash(one.id), await cash(two.id)]

    const first = await expireOverdueBonusAwards({ tenant: f.tenant, tx })
    assert.deepEqual(first.zeroWageringReleased.map((r) => r.awardId).sort(), [stuckBonus.id, stuckMain.id].sort())
    assert.equal(first.failed, 0)
    assert.deepEqual(await statuses(tx, [stuckBonus.id, stuckMain.id, withWagering.id]), ['completed', 'completed', 'active'])
    assert.equal(await cash(one.id), c1 + 40)
    assert.equal(Number((await wallet(tx, one.id)).bonus), 0)
    assert.equal(await cash(two.id), c2 + 60)
    assert.equal(Number((await wallet(tx, three.id)).bonus), 50, 'a card with wagering to do keeps its money')

    const second = await expireOverdueBonusAwards({ tenant: f.tenant, tx })
    assert.deepEqual([second.zeroWageringReleased.length, second.failed], [0, 0])
    assert.equal(await cash(one.id), c1 + 40, 'paid once')
    assert.equal(await cash(two.id), c2 + 60, 'paid once')
  })
})

// ---------------------------------------------------------------------------------------------------------------
/** Committed rows for a race: two connections cannot see a rolled-back transaction's rows. Cleans up after itself. */
async function race(run: (f: Awaited<ReturnType<typeof fixture>>, player: any) => Promise<void>) {
  const f = await fixture(db)
  let userId: number | null = null
  try {
    const player = await f.player('REGULAR')
    userId = player.id
    // Warm the pool, so both claims start on open connections instead of one waiting for a connect
    // (memory: a cold pool staggers the race and the test passes on luck).
    await Promise.all(Array.from({ length: 8 }, () => pool.query('SELECT pg_sleep(0.05)')))
    await run(f, player)
  } finally {
    if (userId != null) {
      const campaigns = (await db.select({ c: t.bonusAwards.campaignId }).from(t.bonusAwards).where(eq(t.bonusAwards.userId, userId))).map((r: any) => r.c)
      await db.delete(t.walletLedger).where(eq(t.walletLedger.userId, userId))
      await db.delete(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, f.tenant))
      await db.delete(t.bonusAwards).where(eq(t.bonusAwards.userId, userId))
      if (campaigns.length) await db.delete(t.bonusCampaigns).where(inArray(t.bonusCampaigns.id, campaigns))
      await db.delete(t.wallets).where(eq(t.wallets.userId, userId))
      await db.delete(t.users).where(eq(t.users.id, userId))
    }
    await db.delete(t.bonusCampaigns).where(eq(t.bonusCampaigns.tenant, f.tenant))
    await db.delete(t.appConfigs).where(eq(t.appConfigs.whitelabelId, f.tenant))
    await db.delete(t.whitelabels).where(eq(t.whitelabels.id, f.tenant))
  }
}

test('two activations of cards of different deposits at the same time give the player one active card', async () => {
  await race(async (f, player) => {
    const a = await card(db, f.tenant, player.id, { ref: 'dr:race-a', amount: '100', wageringReq: '1000' })
    const b = await card(db, f.tenant, player.id, { ref: 'dr:race-b', amount: '100', wageringReq: '1000' })
    const results = await Promise.allSettled([activateBonusAward(a.id, player.id, f.tenant), activateBonusAward(b.id, player.id, f.tenant)])
    const outcome = results.map((r) => (r.status === 'rejected' ? String(r.reason?.message) : 'ok'))
    assert.equal(outcome.filter((o) => o === 'ok').length, 1, `exactly one activation succeeds: ${JSON.stringify(outcome)}`)
    assert.ok(outcome.includes(ALREADY_ACTIVE), `the other is refused as already active: ${JSON.stringify(outcome)}`)
    assert.deepEqual((await statuses(db, [a.id, b.id])).sort(), ['active', 'pending'], 'one card active, the other still pending')
    assert.equal(Number((await wallet(db, player.id)).bonus), 100, 'one card\'s money')
  })
})

test('two switches at the same time leave one active card', async () => {
  await race(async (f, player) => {
    const current = await card(db, f.tenant, player.id, { ref: 'dr:race-0', status: 'active', amount: '300', wageringReq: '3000' })
    await setBonus(db, player.id, '300')
    const a = await card(db, f.tenant, player.id, { ref: 'dr:race-a', amount: '100', wageringReq: '1000' })
    const b = await card(db, f.tenant, player.id, { ref: 'dr:race-b', amount: '120', wageringReq: '1200' })
    const results = await Promise.allSettled([switchBonusAward(a.id, player.id, f.tenant), switchBonusAward(b.id, player.id, f.tenant)])
    const outcome = results.map((r) => (r.status === 'rejected' ? String(r.reason?.message) : 'ok'))
    assert.deepEqual(outcome, ['ok', 'ok'], 'switches run one after the other; both succeed')
    const all = await db.select().from(t.bonusAwards).where(eq(t.bonusAwards.userId, player.id))
    const active = all.filter((r: any) => r.status === 'active')
    assert.equal(active.length, 1, `one active card: ${JSON.stringify(all.map((r: any) => [r.id, r.status]))}`)
    assert.equal((await awardRow(db, current.id)).status, 'cancelled')
    assert.equal(Number((await wallet(db, player.id)).bonus), Number(active[0].amount), 'the bonus wallet holds the surviving card\'s money only')
  })
})

test('two expiry runs at the same time release a stuck Wagering 0 card once', async () => {
  await race(async (f, player) => {
    const stuck = await card(db, f.tenant, player.id, { status: 'active', amount: '70' })
    await setBonus(db, player.id, '70')
    const cashBefore = Number((await wallet(db, player.id)).cash)
    const runs = await Promise.all([
      expireOverdueBonusAwards({ tenant: f.tenant, tx: db }),
      expireOverdueBonusAwards({ userId: player.id, tenant: f.tenant, tx: db }),
    ])
    assert.equal(runs.reduce((n, r) => n + r.zeroWageringReleased.length, 0), 1, `one run releases it: ${JSON.stringify(runs)}`)
    assert.equal(runs.reduce((n, r) => n + r.failed, 0), 0)
    assert.equal((await awardRow(db, stuck.id)).status, 'completed')
    assert.equal(Number((await wallet(db, player.id)).cash), cashBefore + 70, 'paid once')
    const releases = (await db.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.tenant, f.tenant))).filter((r: any) => r.meta?.type === 'bonus_release')
    assert.equal(releases.length, 1, 'one bonus_release ledger row')
  })
})
