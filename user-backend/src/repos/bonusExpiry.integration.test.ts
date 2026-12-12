/**
 * Bonus cards expire (client spec, owner approved 2026-12-12), against real Postgres.
 *
 * Expiry = awardedAt + campaign.expiryBonusDays in IST days; a campaign with no expiryBonusDays never expires and a
 * completed card never expires. A pending card past its expiry becomes 'expired' with no money moved. An active card
 * whose wagering is not complete by its expiry becomes 'expired' and the player loses the bonus money left in the
 * bonus wallet (wallets.bonus to 0, ledger rows of type/category bonus_expired); cash is never touched.
 *
 * The expiry runs every 15 minutes across all tenants (admin-backend bonusExpiryScheduler) and lazily for the player
 * at the start of bonusData and of the activate / switch mutations, so the page never shows a stale card. The page
 * also shows which card the player activated (activatedAt).
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts). Every test but the race
 * runs inside a transaction that is always rolled back; the race needs two real connections, so it commits its own
 * whitelabel and deletes everything it made at the end.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/repos/bonusExpiry.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { and, inArray } from 'drizzle-orm'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../db/client.js')
const { activateBonusAward, switchBonusAward } = await import('./userAppRepo.js')
const { userAppQueryResolvers } = await import('../domains/userApp/resolvers/queries.js')
const { expireOverdueBonusAwards } = await import('@shared/services/bonusExpiry.js')
test.before(() => guard(pool))
test.after(() => pool.end())
test.afterEach(() => mock.restoreAll())

const DAY = 24 * 60 * 60 * 1000
const daysAgo = (n: number) => new Date(Date.now() - n * DAY)
const BEFORE_ACTIVATION = 'Expired before activation'
const BEFORE_WAGERING = 'Expired before wagering was complete'

type CardOpts = {
  status?: 'pending' | 'active' | 'completed' | 'cancelled' | 'expired'
  awardedDaysAgo: number
  expiryDays?: number | null
  amount?: string
  wageringReq?: string
  currentWagering?: string
}

async function card(tx: any, tenant: string, userId: number, o: CardOpts) {
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'bonus expiry', domain: 'casino', type: 'deposit', status: 'active', currency: 'INR',
    distributionType: 'roll_over', rulesJson: {}, expiryBonusDays: o.expiryDays === undefined ? 3 : o.expiryDays,
  }).returning()
  const [award] = await tx.insert(t.bonusAwards).values({
    userId, campaignId: campaign.id, domain: 'casino', type: 'deposit', status: o.status ?? 'pending', amount: o.amount ?? '100',
    // Wagering to do by default: a Roll Over card with none completes on activation (bonusActivationHygiene test).
    wageringReq: o.wageringReq ?? '500', currentWagering: o.currentWagering ?? '0', distributionType: 'roll_over',
    triggerAmount: '1000', awardedAt: daysAgo(o.awardedDaysAgo),
  }).returning()
  return award
}
const awardRow = async (tx: any, id: number) => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, id)))[0]
const statuses = async (tx: any, ids: number[]) => Promise.all(ids.map(async (id) => (await awardRow(tx, id)).status))
const wallet = async (tx: any, userId: number) => (await tx.select().from(t.wallets).where(eq(t.wallets.userId, userId)))[0]
const setBonus = (tx: any, userId: number, bonus: string) => tx.update(t.wallets).set({ bonus }).where(eq(t.wallets.userId, userId))
const expiryLedger = async (tx: any, walletId: number) =>
  (await tx.select().from(t.ledgerEntries).where(eq(t.ledgerEntries.walletId, walletId))).filter((r: any) => r.meta?.type === 'bonus_expired')
const expiryWalletLedger = async (tx: any, userId: number) =>
  tx.select().from(t.walletLedger).where(and(eq(t.walletLedger.userId, userId), eq(t.walletLedger.category, 'bonus_expired')))
const ctxFor = (userId: number, tenant: string) => ({ auth: { userId, tenant } }) as any

test('bonusData expires the player\'s overdue cards first: pending ones with no money moved, the active one with the bonus money left', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const other = await f.player('REGULAR')
    const overduePending = await card(tx, f.tenant, player.id, { awardedDaysAgo: 5 })
    const overdueActive = await card(tx, f.tenant, player.id, { status: 'active', awardedDaysAgo: 5, amount: '300', wageringReq: '1500', currentWagering: '400' })
    const freshPending = await card(tx, f.tenant, player.id, { awardedDaysAgo: 1 })
    const noExpiry = await card(tx, f.tenant, player.id, { awardedDaysAgo: 90, expiryDays: null })
    const completed = await card(tx, f.tenant, player.id, { status: 'completed', awardedDaysAgo: 30 })
    const othersOverdue = await card(tx, f.tenant, other.id, { awardedDaysAgo: 5 })
    await setBonus(tx, player.id, '250')
    const before = await wallet(tx, player.id)

    routeDbToTransaction(mock, db, tx)
    const res = await userAppQueryResolvers.bonusData(null, null, ctxFor(player.id, f.tenant))
    mock.restoreAll()

    assert.deepEqual(
      await statuses(tx, [overduePending.id, overdueActive.id, freshPending.id, noExpiry.id, completed.id, othersOverdue.id]),
      ['expired', 'expired', 'pending', 'pending', 'completed', 'pending'],
      'only this player\'s overdue cards expire; a fresh card, a card of a campaign without expiry and a completed card do not',
    )
    const listed = new Map((res.data as any[]).map((c) => [Number(c.id), c.status]))
    assert.equal(listed.get(overduePending.id), 'expired', 'the page lists the card as expired, not stale')
    assert.equal(listed.get(overdueActive.id), 'expired')

    const p = await awardRow(tx, overduePending.id)
    assert.equal(p.adminStatusUpdatedByRemark, BEFORE_ACTIVATION)
    assert.ok(p.completedAt, 'the expired card carries when it expired')
    const a = await awardRow(tx, overdueActive.id)
    assert.equal(a.adminStatusUpdatedByRemark, BEFORE_WAGERING)
    assert.ok(a.completedAt)

    const after = await wallet(tx, player.id)
    assert.equal(Number(after.bonus), 0, 'the bonus money left is removed')
    assert.equal(Number(after.cash), Number(before.cash), 'cash is not touched')
    const [ledger, ...moreLedger] = await expiryLedger(tx, after.id)
    assert.equal(moreLedger.length, 0)
    assert.equal(ledger.type, 'debit')
    assert.equal(Number(ledger.amount), 250)
    assert.equal(Number(ledger.balanceBefore), 250)
    assert.equal(Number(ledger.balanceAfter), 0)
    assert.equal(ledger.meta.bonusAwardId, overdueActive.id)
    const [wl, ...moreWl] = await expiryWalletLedger(tx, player.id)
    assert.equal(moreWl.length, 0)
    assert.equal(wl.walletType, 'bonus')
    assert.equal(wl.direction, 'debit')
    assert.equal(Number(wl.amount), 250)
    assert.equal(wl.referenceId, String(overdueActive.id))
  })
})

test('the scheduled run covers every player; an active card with no wagering left is released, not expired; a second run changes nothing', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const one = await f.player('REGULAR')
    const two = await f.player('REGULAR')
    const p1 = await card(tx, f.tenant, one.id, { awardedDaysAgo: 4 })
    const a2 = await card(tx, f.tenant, two.id, { status: 'active', awardedDaysAgo: 4, wageringReq: '500', currentWagering: '10' })
    const three = await f.player('REGULAR')
    const noWagering = await card(tx, f.tenant, three.id, { status: 'active', awardedDaysAgo: 4, wageringReq: '0', amount: '40' })
    await setBonus(tx, two.id, '80')
    await setBonus(tx, three.id, '40')
    const threeCash = Number((await wallet(tx, three.id)).cash)

    const first = await expireOverdueBonusAwards({ tenant: f.tenant, tx })
    assert.deepEqual(first.pendingExpired.map((r) => r.id), [p1.id])
    assert.deepEqual(first.activeExpired.map((r) => [r.awardId, r.bonusRemoved]), [[a2.id, 80]])
    // wagering_req 0 is no wagering left: the card is not expired; it is completed and released (owner 2026-12-12).
    assert.deepEqual(first.zeroWageringReleased.map((r) => r.awardId), [noWagering.id])
    assert.deepEqual(await statuses(tx, [p1.id, a2.id, noWagering.id]), ['expired', 'expired', 'completed'])
    assert.equal(Number((await wallet(tx, three.id)).bonus), 0)
    assert.equal(Number((await wallet(tx, three.id)).cash), threeCash + 40, 'its money is released to cash, not lost')

    const second = await expireOverdueBonusAwards({ tenant: f.tenant, tx })
    assert.deepEqual([second.pendingExpired.length, second.activeExpired.length, second.zeroWageringReleased.length, second.failed], [0, 0, 0, 0])
    assert.equal((await expiryLedger(tx, (await wallet(tx, two.id)).id)).length, 1, 'the money is removed once')
  })
})

test('activating an overdue pending card is refused as expired, and the card is expired', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const overdue = await card(tx, f.tenant, player.id, { awardedDaysAgo: 5 })
    routeDbToTransaction(mock, db, tx)
    await assert.rejects(activateBonusAward(overdue.id, player.id, f.tenant), { message: 'Bonus has expired' })
    mock.restoreAll()
    assert.equal((await awardRow(tx, overdue.id)).status, 'expired')
    assert.equal(Number((await wallet(tx, player.id)).bonus), 0)
  })
})

test('an overdue active card expires before the player activates a new card, and the new card records activatedAt', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const old = await card(tx, f.tenant, player.id, { status: 'active', awardedDaysAgo: 5, amount: '300', wageringReq: '900' })
    const next = await card(tx, f.tenant, player.id, { awardedDaysAgo: 0 })
    await setBonus(tx, player.id, '300')
    routeDbToTransaction(mock, db, tx)
    const listed = await activateBonusAward(next.id, player.id, f.tenant)
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [old.id, next.id]), ['expired', 'active'])
    assert.equal(Number((await wallet(tx, player.id)).bonus), 100, 'the expired card\'s money is gone; the new card\'s is credited')
    const row = await awardRow(tx, next.id)
    assert.ok(row.activatedAt instanceof Date && Date.now() - row.activatedAt.getTime() < 60_000, 'activated_at is stamped')
    const item = (listed as any[]).find((c) => Number(c.id) === next.id)
    assert.equal(item.activatedAt, row.activatedAt.toISOString(), 'bonusData returns it')
    assert.equal((listed as any[]).find((c) => Number(c.id) === old.id).activatedAt, null, 'a card made active before the column has none')
  })
})

test('switching: an overdue target card is refused as expired; an overdue active card expires before the switch', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    const old = await card(tx, f.tenant, player.id, { status: 'active', awardedDaysAgo: 5, amount: '300', wageringReq: '900' })
    const overdueTarget = await card(tx, f.tenant, player.id, { awardedDaysAgo: 6 })
    const next = await card(tx, f.tenant, player.id, { awardedDaysAgo: 0, amount: '120' })
    await setBonus(tx, player.id, '300')
    routeDbToTransaction(mock, db, tx)
    await assert.rejects(switchBonusAward(overdueTarget.id, player.id, f.tenant), { message: 'Bonus has expired' })
    await switchBonusAward(next.id, player.id, f.tenant)
    mock.restoreAll()
    assert.deepEqual(await statuses(tx, [old.id, overdueTarget.id, next.id]), ['expired', 'expired', 'active'])
    const w = await wallet(tx, player.id)
    assert.equal(Number(w.bonus), 120)
    assert.equal((await expiryLedger(tx, w.id)).length, 1, 'the old card\'s money left as an expiry, not as a switch forfeit')
    assert.ok((await awardRow(tx, next.id)).activatedAt)
  })
})

test('two expiry runs at the same time remove the bonus money once', async () => {
  // Committed rows: the two runs use two connections, as the scheduler and a player's page load would.
  const f = await fixture(db)
  const madeCampaigns: number[] = []
  let userId: number | null = null
  try {
    const player = await f.player('REGULAR')
    userId = player.id
    const active = await card(db, f.tenant, player.id, { status: 'active', awardedDaysAgo: 5, amount: '300', wageringReq: '900' })
    madeCampaigns.push(active.campaignId)
    await setBonus(db, player.id, '300')
    // Warm the pool, so both runs start on open connections instead of one waiting for a connect.
    await Promise.all(Array.from({ length: 8 }, () => pool.query('SELECT pg_sleep(0.05)')))

    const runs = await Promise.all([
      expireOverdueBonusAwards({ tenant: f.tenant, tx: db }),
      expireOverdueBonusAwards({ userId: player.id, tenant: f.tenant, tx: db }),
    ])
    assert.equal(runs.reduce((n, r) => n + r.activeExpired.length, 0), 1, `one run expires the card: ${JSON.stringify(runs)}`)
    assert.equal(runs.reduce((n, r) => n + r.failed, 0), 0)
    const w = await wallet(db, player.id)
    assert.equal(Number(w.bonus), 0)
    assert.equal((await expiryLedger(db, w.id)).length, 1, 'one bonus_expired debit')
    assert.equal((await expiryWalletLedger(db, player.id)).length, 1, 'one bonus_expired wallet_ledger row')
    assert.equal((await awardRow(db, active.id)).status, 'expired')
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
